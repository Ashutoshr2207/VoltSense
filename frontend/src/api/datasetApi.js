import apiRequest from "./api";

const datasetReads = new Map();

export async function uploadDataset(vehicleId, file, sourceType = "user_upload") {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("sourceType", sourceType);

  const response = await apiRequest(`/vehicles/${vehicleId}/datasets`, {
    method: "POST",
    body: formData
  });
  datasetReads.clear();
  return response.data.dataset;
}

export async function triggerProcessing(datasetId, options = {}) {
  const response = await apiRequest(`/datasets/${datasetId}/process`, {
    method: "POST",
    body: JSON.stringify(options),
    headers: { "Content-Type": "application/json" }
  });
  datasetReads.clear();
  return response.data; // { pipelineRunId, datasetId, status, startedAt }
}

export async function getProcessingStatus(datasetId, { signal } = {}) {
  const response = await apiRequest(`/datasets/${datasetId}/status`, { signal });
  return response.data; // { datasetId, status, pipelineRun }
}

export function fetchDatasetsForVehicle(vehicleId) {
  const key = JSON.stringify([localStorage.getItem('voltsense_token'), vehicleId]);
  if (!datasetReads.has(key)) {
    const pending = apiRequest(`/vehicles/${vehicleId}/datasets`).then(({ data }) => data).finally(() => {
      if (datasetReads.get(key) === pending) datasetReads.delete(key);
    });
    datasetReads.set(key, pending);
  }
  return datasetReads.get(key);
}

export async function deleteDataset(datasetId) {
  const response = await apiRequest(`/datasets/${datasetId}`, {
    method: "DELETE"
  });
  datasetReads.clear();
  return response.data;
}

// Poll actual persisted state; waiting never implies successful processing.
export async function waitForProcessing(datasetId, { pipelineRunId, onStatus, intervalMs = 500, timeoutMs = 60000, signal } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    signal?.throwIfAborted();
    const state = await getProcessingStatus(datasetId, { signal });
    signal?.throwIfAborted();
    if (pipelineRunId && state.pipelineRun?.id !== pipelineRunId) throw new Error('A different processing attempt is now active. Refresh the dataset status.');
    onStatus?.(state);
    if (state.status === 'failed' || state.pipelineRun?.status === 'failed') {
      datasetReads.clear();
      throw new Error(state.pipelineRun?.errors?.join('; ') || 'Dataset processing failed.');
    }
    if (state.status === 'processed' && state.pipelineRun?.status === 'completed') {
      datasetReads.clear();
      return state;
    }
    if (Date.now() >= deadline) throw new Error('Processing is still running. Refresh to check its status.');
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
