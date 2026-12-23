import type { MetadataRoute } from 'next';

/** Lets people add the app to their home screen. iPhones show alerts only for apps added that way. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'YogaOS Management', short_name: 'Yoga Studio', start_url: '/', scope: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#047857',
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
  };
}
