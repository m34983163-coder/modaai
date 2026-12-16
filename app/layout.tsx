import type { Metadata, Viewport } from 'next';
import './globals.css';
import { APP_VERSION } from '@/lib/version';

export const metadata: Metadata = {
  title: 'RekoAi — مساعدك الدراسي',
  description: 'مساعد دراسي بالذكاء الاصطناعي للثانوي والبكالوريا: شرح، امتحانات، وخطط مراجعة على منهج مرحلتك.',
  applicationName: 'RekoAi',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  other: { 'rekoai-version': APP_VERSION },
  appleWebApp: {
    capable: true,
    title: 'RekoAi',
    statusBarStyle: 'black-translucent',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#07070c',
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <script
          // A phone that once had a service worker can keep serving an old
          // build forever; there is none in this app, so drop any leftover.
          dangerouslySetInnerHTML={{
            __html:
              "if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(r){r.forEach(function(x){x.unregister()})}).catch(function(){})}",
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
