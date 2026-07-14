const fs = require('fs');
const path = require('path');
const https = require('https');

const modelsDir = path.join(__dirname, 'models');
if (!fs.existsSync(modelsDir)) {
  fs.mkdirSync(modelsDir);
}

const baseUrl = 'https://raw.githubusercontent.com/justadudewhohacks/face-api.js/master/weights/';
const files = [
  'ssd_mobilenetv1_model-weights_manifest.json',
  'ssd_mobilenetv1_model-shard1',
  'ssd_mobilenetv1_model-shard2',
  'face_landmark_68_model-weights_manifest.json',
  'face_landmark_68_model-shard1',
  'face_recognition_model-weights_manifest.json',
  'face_recognition_model-shard1',
  'face_recognition_model-shard2'
];

async function download(filename) {
  const fileUrl = baseUrl + filename;
  const dest = path.join(modelsDir, filename);
  
  if (fs.existsSync(dest)) {
    console.log(`Skipping ${filename}, already exists.`);
    return;
  }

  return new Promise((resolve, reject) => {
    console.log(`Downloading ${filename}...`);
    const file = fs.createWriteStream(dest);
    https.get(fileUrl, response => {
      if (response.statusCode === 200) {
        response.pipe(file);
        file.on('finish', () => {
          file.close(resolve);
        });
      } else if (response.statusCode === 302 || response.statusCode === 301) {
         https.get(response.headers.location, resp2 => {
            resp2.pipe(file);
            file.on('finish', () => file.close(resolve));
         }).on('error', reject);
      } else {
        fs.unlink(dest, () => reject(`Failed to download ${filename}: ${response.statusCode}`));
      }
    }).on('error', err => {
      fs.unlink(dest, () => reject(err));
    });
  });
}

async function run() {
  for (const f of files) {
    try {
      await download(f);
      console.log(`Successfully downloaded ${f}`);
    } catch (e) {
      console.error(e);
    }
  }
  console.log("All models downloaded!");
}
run();
