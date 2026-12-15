import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'RekoAi — مساعدك الدراسي',
    short_name: 'RekoAi',
    description:
      'مساعد دراسي بالذكاء الاصطناعي للثانوي والبكالوريا: شرح، امتحانات، وخطط مراجعة على منهج مرحلتك.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#07070c',
    theme_color: '#07070c',
    lang: 'ar',
    dir: 'rtl',
    categories: ['education', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-192-maskable.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
