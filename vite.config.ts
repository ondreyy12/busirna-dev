import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig({
  base:'/busirna-dev/',
  plugins:[
    react(),
    VitePWA({
      registerType:'autoUpdate',
      injectRegister:'auto',
      includeAssets:['favicon-32.png','apple-touch-icon.png'],
      manifest:{
        id:'/busirna-dev/',
        name:'Bušírna DEV - testovací verze',
        short_name:'Bušírna DEV',
        description:'TESTOVACÍ VERZE Bušírny pro vývoj a ověřování změn.',
        lang:'cs',
        display:'standalone',
        orientation:'portrait',
        start_url:'/busirna-dev/',
        scope:'/busirna-dev/',
        theme_color:'#20120b',
        background_color:'#20120b',
        icons:[
          {src:'icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},
          {src:'icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},
          {src:'icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}
        ]
      },
      workbox:{
        cleanupOutdatedCaches:true,
        globPatterns:['**/*.{js,css,html,png,webp,svg,ico,webmanifest}'],
        maximumFileSizeToCacheInBytes:5*1024*1024
      }
    })
  ]
});
