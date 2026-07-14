const puppeteer = require('puppeteer');

(async () => {
  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  const page = await browser.newPage();

  // Set desktop viewport size so sidebar is fully visible and clickable
  await page.setViewport({ width: 1280, height: 800 });

  // Listen for console logs
  page.on('console', msg => {
    console.log(`[BROWSER CONSOLE] ${msg.type().toUpperCase()}: ${msg.text()}`);
  });

  // Listen for page errors (uncaught exceptions)
  page.on('pageerror', err => {
    console.error(`[BROWSER ERROR] ${err.toString()}`);
  });

  // Listen for network response errors
  page.on('response', response => {
    if (response.status() >= 400) {
      console.log(`[NETWORK ERROR] Status ${response.status()} on ${response.url()}`);
    }
  });

  console.log('Navigating to http://localhost:3001...');
  await page.goto('http://localhost:3001', { waitUntil: 'networkidle2' });

  console.log('Waiting for landing page...');
  await page.waitForSelector('#portal-tab-admin', { timeout: 10000 });

  console.log('Clicking Admin Portal Tab...');
  await page.click('#portal-tab-admin');

  console.log('Typing credentials...');
  await page.type('#admin-email', 'admin@gcuf.edu.pk');
  await page.type('#admin-password', 'admin123');

  console.log('Clicking Sign In...');
  await page.click('#btn-admin-signin');

  console.log('Waiting for admin layout...');
  await page.waitForSelector('#admin-layout', { timeout: 10000 });
  console.log('Successfully logged in!');

  // Wait 3 seconds for rendering/listeners/charts to finish loading
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 3000)));

  console.log('Attempting to click "Live Scanner" in the sidebar...');
  const scannerButton = await page.$('.nav-item[data-section="scanner"]');
  if (scannerButton) {
    console.log('Found scanner button, clicking...');
    await scannerButton.click();
    console.log('Clicked successfully!');
  } else {
    console.error('Scanner button not found!');
  }

  // Wait another 3 seconds to see if scanner screen shows up and if there are errors
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 3000)));

  console.log('Checking active sections...');
  const isScannerVisible = await page.evaluate(() => {
    const el = document.getElementById('sec-scanner');
    return el && el.style.display !== 'none';
  });
  console.log(`Is scanner screen visible? ${isScannerVisible}`);

  console.log('Done testing.');
  await browser.close();
})().catch(err => {
  console.error('Test script failed:', err);
  process.exit(1);
});
