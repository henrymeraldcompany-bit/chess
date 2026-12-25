import {defineConfig} from '@playwright/test';
const port=Number(process.env.E2E_PORT||4173);
export default defineConfig({
 testDir:'./e2e',
 timeout:90_000,
 expect:{timeout:15_000},
 workers:1,
 use:{baseURL:`http://127.0.0.1:${port}`,headless:true,actionTimeout:15000,...(process.env.CHROMIUM_PATH?{launchOptions:{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}}:{})},
 webServer:{command:`npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,url:`http://127.0.0.1:${port}`,timeout:30_000,reuseExistingServer:!process.env.CI}
});
