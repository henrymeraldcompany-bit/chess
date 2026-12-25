import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./e2e',
 timeout:90_000,
 expect:{timeout:15_000},
 workers:1,
 use:{baseURL:'http://127.0.0.1:4173',headless:true,actionTimeout:15000,...(process.env.CHROMIUM_PATH?{launchOptions:{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}}:{})},
 webServer:{command:'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',url:'http://127.0.0.1:4173',timeout:30_000,reuseExistingServer:!process.env.CI}
});
