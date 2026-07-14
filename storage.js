/**
 * storage.js — Firebase Storage Helpers
 * GCUF AI Attendance System
 */

/**
 * Upload a student photo to Firebase Storage
 * @param {string} studentId
 * @param {string} dataUrl - Base64 data URL
 * @param {number} index - Photo index (0-4)
 * @returns {Promise<string>} Download URL
 */
async function storageUploadPhoto(studentId, dataUrl, index) {
  // Convert data URL to Blob
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
  const path = `students/${studentId}/photo_${index}.${ext}`;
  const ref = storage.ref(path);
  const snapshot = await ref.put(blob, { contentType: blob.type });
  return snapshot.ref.getDownloadURL();
}

/**
 * Upload all student photos and return download URLs
 * @param {string} studentId
 * @param {Array<string>} dataUrls - Array of base64 data URLs
 * @returns {Promise<Array<string>>} Download URLs
 */
async function storageUploadAllPhotos(studentId, dataUrls) {
  const uploads = dataUrls
    .filter(url => url && url !== 'simulated')
    .map((url, i) => storageUploadPhoto(studentId, url, i));
  return Promise.all(uploads);
}

/**
 * Delete all photos for a student
 * @param {string} studentId
 * @param {number} count - Number of photos to delete
 */
async function storageDeleteStudentPhotos(studentId, count = 5) {
  const deletions = [];
  for (let i = 0; i < count; i++) {
    for (const ext of ['jpg', 'png']) {
      const path = `students/${studentId}/photo_${i}.${ext}`;
      const ref = storage.ref(path);
      deletions.push(ref.delete().catch(() => {})); // Ignore if not found
    }
  }
  return Promise.all(deletions);
}

/**
 * Get a placeholder avatar data URL for students without photos
 * @param {string} initials
 * @returns {string} Data URL of a generated avatar
 */
function storageGetAvatarDataUrl(initials, size = 80) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  // Background
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
  // Text
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${size * 0.38}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((initials || '?').slice(0, 2).toUpperCase(), size / 2, size / 2);
  return canvas.toDataURL('image/png');
}
