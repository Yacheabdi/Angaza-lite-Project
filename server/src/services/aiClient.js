const baseUrl = process.env.AI_SERVICE_URL || "http://127.0.0.1:8001";
const timeoutMs = Number(process.env.AI_TIMEOUT_MS) || 15000;

async function post(path, form) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`AI service returned ${response.status}`);
  return response.json();
}

export async function detectFrame(buffer, cameraId = null) {
  try {
    const form = new FormData();
    form.append("frame", new Blob([buffer], { type: "image/jpeg" }), "frame.jpg");
    if (cameraId) form.append("camera_id", String(cameraId));
    const result = await post("/detect", form);
    return {
      faces: Array.isArray(result.faces) ? result.faces : [],
      poses: Array.isArray(result.poses) ? result.poses : [],
      fire: result.fire || { detected: false, type: null, confidence: 0, box: null, flicker: 0 },
      width: Number(result.width) || 640,
      height: Number(result.height) || 480,
      available: result.available === true,
      pose_available: result.pose_available === true,
      pose_backend: result.pose_backend || null,
      fire_available: result.fire_available !== false,
      inference_ms: Number(result.inference_ms) || 0,
      error: result.error,
    };
  } catch (error) {
    return {
      faces: [],
      poses: [],
      fire: { detected: false, type: null, confidence: 0, box: null, flicker: 0 },
      width: 640,
      height: 480,
      available: false,
      pose_available: false,
      pose_backend: null,
      fire_available: false,
      inference_ms: 0,
      error: error.message,
    };
  }
}

export async function embedImages(buffers) {
  try {
    const form = new FormData();
    buffers.forEach((buffer, index) => {
      form.append("files", new Blob([buffer], { type: "image/jpeg" }), `sample-${index}.jpg`);
    });
    const result = await post("/embed", form);
    return {
      embeddings: Array.isArray(result.embeddings) ? result.embeddings : [],
      count: Number(result.count) || 0,
      available: result.available === true,
      error: result.error,
    };
  } catch (error) {
    return { embeddings: [], count: 0, available: false, error: error.message };
  }
}
