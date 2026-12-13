import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { useApp } from '../context/AppContext';
import useVehicleDetail from '../hooks/useVehicleDetail';
import {
  uploadDataset,
  triggerProcessing,
  fetchDatasetsForVehicle,
  waitForProcessing,
  deleteDataset
} from '../api/datasetApi';
import CsvUploadPanel from '../components/common/CsvUploadPanel';
import DatasetStatusPanel from '../components/common/DatasetStatusPanel';
import { Card, PageHeader, EmptyState, ErrorState, Btn, Badge, ConfirmDialog } from '../components/common/ui';
import { formatTimestampIST } from '../utils/mappers';

export default function DataIngestion() {
  const { setCurrentTab, refreshVehicles, refreshPredictions, setIsAddVehicleModalOpen } = useApp();
  const { vehicle: v, loading, error, retry } = useVehicleDetail();

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const [uploadStage, setUploadStage] = useState('');
  const [latestDs, setLatestDs] = useState(null);
  const [datasetsList, setDatasetsList] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [pipelineRunId, setPipelineRunId] = useState(null);
  const [processingStatus, setProcessingStatus] = useState(null);
  const [datasetToDelete, setDatasetToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const uploadAttempt = useRef(null);
  const vehicleId = v?.id;
  const currentVehicleId = useRef(null);
  const datasetRequest = useRef(null);

  useLayoutEffect(() => {
    currentVehicleId.current = vehicleId;
    return () => {
      currentVehicleId.current = null;
      datasetRequest.current = null;
      uploadAttempt.current?.abort();
    };
  }, [vehicleId]);

  const onFileChange = () => {
    setUploadError('');
    setUploadSuccess('');
  };

  const loadDatasets = useCallback(async (signal) => {
    if (!vehicleId || currentVehicleId.current !== vehicleId || signal?.aborted) return;
    const request = {};
    datasetRequest.current = request;
    const isCurrent = () => datasetRequest.current === request && currentVehicleId.current === vehicleId && !signal?.aborted;
    setLoadingList(true);
    try {
      const res = await fetchDatasetsForVehicle(vehicleId);
      if (!isCurrent()) return;
      const list = res?.datasets || [];
      setDatasetsList(list);
      setLatestDs((prev) => {
        const selected = prev && list.find((d) => (d.id || d._id) === (prev.id || prev._id));
        return selected || list[0] || null;
      });
    } catch (err) {
      if (isCurrent()) console.warn('Failed to fetch vehicle datasets:', err);
    } finally {
      if (isCurrent()) setLoadingList(false);
    }
  }, [vehicleId]);

  useEffect(() => {
    setLatestDs(null);
    setDatasetsList([]);
    setLoadingList(false);
    setPipelineRunId(null);
    setProcessingStatus(null);
    setUploading(false);
    setUploadStage('');
    loadDatasets();
  }, [loadDatasets]);

  const onSavedStatus = useCallback((state) => {
    setLatestDs((previous) =>
      previous?.id === state.datasetId && previous.status !== state.status
        ? { ...previous, status: state.status }
        : previous
    );
  }, []);

  const handleAnalyze = async (file) => {
    if (!file || !v?.id || uploading) return;
    const attempt = new AbortController();
    uploadAttempt.current = attempt;
    setUploading(true);
    setUploadError('');
    setUploadSuccess('');
    setPipelineRunId(null);
    setProcessingStatus(null);
    try {
      setUploadStage('Verifying file format…');
      const dataset = await uploadDataset(v.id, file, 'user_upload');
      if (!attempt.signal.aborted) {
        setUploadStage('Validating schema and telemetry headers…');
        setLatestDs(dataset);
      }
      const run = await triggerProcessing(dataset.id);
      if (attempt.signal.aborted) return;
      setPipelineRunId(run.pipelineRunId);
      await waitForProcessing(dataset.id, {
        pipelineRunId: run.pipelineRunId,
        signal: attempt.signal,
        onStatus: (state) => {
          setProcessingStatus(state);
          const active = Object.entries(state.pipelineRun?.stages || {}).filter(([, stage]) => stage.status === 'processing');
          setUploadStage(active.length ? active.map(([name]) => name.replace(/([A-Z])/g, ' $1')).join(', ') : 'Processing dataset…');
        }
      });
      setUploadStage('Refreshing battery models…');
      if (refreshVehicles) await refreshVehicles();
      if (attempt.signal.aborted) return;
      if (retry) retry();
      if (refreshPredictions) refreshPredictions();
      await loadDatasets(attempt.signal);
      if (attempt.signal.aborted) return;
      setUploadStage('');
      setUploadSuccess(`Finished processing "${file.name}". See the saved results for the analyses available for this file.`);
    } catch (err) {
      if (attempt.signal.aborted) return;
      await loadDatasets(attempt.signal);
      if (attempt.signal.aborted) return;
      setUploadStage('');
      setUploadError(err?.message || 'Failed to process battery dataset.');
    } finally {
      if (uploadAttempt.current === attempt) {
        uploadAttempt.current = null;
        if (!attempt.signal.aborted) setUploading(false);
      }
    }
  };

  const handleDeleteDataset = async () => {
    if (deleting || !datasetToDelete) return;
    setDeleting(true);
    try {
      await deleteDataset(datasetToDelete.id || datasetToDelete._id);
      setDatasetToDelete(null);
      await loadDatasets();
      if (refreshVehicles) await refreshVehicles();
      if (retry) retry();
      if (refreshPredictions) refreshPredictions();
      setUploadSuccess('Dataset removed successfully. Vehicle metrics have been recalibrated.');
      setTimeout(() => setUploadSuccess(''), 4000);
    } catch (err) {
      setUploadError(err?.message || 'Failed to remove dataset.');
    } finally {
      setDeleting(false);
    }
  };

  if (!loading && !v?.id) {
    return (
      <div className="space-y-space-xl pb-16">
        <PageHeader title="Dataset Ingestion" />
        <Card>
          <EmptyState
            title="Add a vehicle before ingesting telemetry"
            text="Create your vehicle profile, then upload battery cycle logs."
            actionLabel="Add vehicle"
            onAction={() => setIsAddVehicleModalOpen(true)}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-space-xl pb-16">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-on-surface-variant font-mono text-[11px] uppercase tracking-wider mb-1">
            <span className="h-2 w-2 rounded-full bg-primary animate-pulse"></span>
            <span>Data Pipeline</span>
            <span>/</span>
            <span className="text-primary font-semibold">CSV Telemetry Ingestion</span>
          </div>
          <PageHeader
            title="Dataset Ingestion"
            subtitle="Upload EV battery telemetry logs, monitor automated validation stages, and manage ingested files."
          />
        </div>

        <div className="flex items-center gap-2">
          <Btn
            variant="secondary"
            size="sm"
            onClick={() => setCurrentTab('analysis')}
            className="flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px] text-primary">speed</span>
            View SOH & RUL
          </Btn>
          <Btn
            variant="secondary"
            size="sm"
            onClick={() => setCurrentTab('anomalies')}
            className="flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px] text-amber-600">warning</span>
            Check Anomalies
          </Btn>
        </div>
      </div>

      {error && <ErrorState onRetry={retry} />}

      {/* CSV Upload Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">
        <div className="lg:col-span-8 space-y-space-md">
          <CsvUploadPanel
            key={v?.id}
            onAnalyze={handleAnalyze}
            onFileChange={onFileChange}
            uploading={uploading}
            stage={uploadStage}
            error={uploadError}
            success={uploadSuccess}
            disabled={!v?.id}
            serverReport={latestDs?.analysisReport?.length ? latestDs.analysisReport : null}
          />
          <DatasetStatusPanel
            dataset={latestDs} pipelineRunId={pipelineRunId} onStatus={onSavedStatus}
            processingStatus={uploading ? processingStatus : undefined}
          />
        </div>

        {/* Guidance and Format Specs */}
        <div className="lg:col-span-4 space-y-space-md">
          <Card title="What to include in your file">
            <ul className="space-y-2 text-body-sm text-on-surface-variant">
              <li><strong className="text-on-surface">Battery health and life</strong> uses cycle numbers and at least seven consecutive completed discharge capacities in Ah, starting at cycle 1.</li>
              <li><strong className="text-on-surface">Charging sessions</strong> use time or timestamp and current readings.</li>
              <li><strong className="text-on-surface">Anomaly screening</strong> uses available voltage, temperature, current, or state of charge readings.</li>
            </ul>
            <p className="mt-3 text-body-sm text-on-surface-variant">
              To try successive uploads, use the three files in order in the matching vehicle folder under <code>sample_data/</code>.
            </p>
          </Card>
        </div>
      </div>

      {/* Ingested Datasets History Table */}
      <Card
        title="Ingested Datasets for this Vehicle"
        subtitle="Manage and review previously uploaded CSV records"
      >
        {loadingList ? (
          <div className="p-8 text-center text-sm text-on-surface-variant font-medium">
            Loading ingested datasets…
          </div>
        ) : datasetsList.length === 0 ? (
          <EmptyState
            icon="folder_open"
            title="No datasets uploaded yet"
            text="Use the upload area above to upload your first EV battery telemetry CSV file."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-container-low border-b border-surface-container-highest/80 text-on-surface-variant uppercase tracking-wider font-semibold">
                <tr>
                  <th className="py-3 px-4">File Name</th>
                  <th className="py-3 px-4">Uploaded At</th>
                  <th className="py-3 px-4">Records</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Anomalies</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container-highest/60">
                {datasetsList.map((ds, idx) => {
                  const dsId = ds.id || ds._id || `${ds.originalFileName || 'dataset'}-${idx}`;
                  const isSuccess = ds.status === 'processed';
                  const isFail = ds.status === 'failed';
                  const unresolved = ds.anomalies?.unresolvedCount || 0;
                  return (
                    <tr key={dsId} className="hover:bg-surface-container-low/50 transition-colors">
                      <td className="py-3.5 px-4 font-medium text-on-surface flex items-center gap-2">
                        <span className="material-symbols-outlined text-[18px] text-primary">description</span>
                        <span>{ds.originalFileName || 'telemetry.csv'}</span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-on-surface-variant">
                        {formatTimestampIST(ds.uploadedAt)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-on-surface">
                        {ds.recordCount ? `${ds.recordCount.toLocaleString()} rows` : '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge tone={isSuccess ? 'good' : isFail ? 'bad' : 'warn'}>
                          {ds.status || 'unknown'}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 font-mono">
                        {unresolved > 0 ? (
                          <span className="text-amber-700 dark:text-amber-400 font-semibold">{unresolved} flagged</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">0 anomalies</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <Btn
                          variant="secondary"
                          size="sm"
                          onClick={() => setDatasetToDelete(ds)}
                          className="text-error hover:bg-error/10 hover:border-error/30 text-[11px] py-1 px-2.5"
                        >
                          Delete
                        </Btn>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(datasetToDelete)}
        title={`Remove ${datasetToDelete?.originalFileName || 'Dataset'}?`}
        message="This will delete this dataset file and automatically recalibrate your vehicle's health predictions and anomaly logs."
        confirmLabel="Remove File"
        tone="critical"
        busy={deleting}
        onConfirm={handleDeleteDataset}
        onCancel={() => setDatasetToDelete(null)}
      />
    </div>
  );
}
