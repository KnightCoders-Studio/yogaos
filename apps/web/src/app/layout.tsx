import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '../context/auth-context';
import { ThemeProvider } from '../context/theme-context';
import { NavHeader } from '../components/nav-header';

export const metadata: Metadata = {
  title: 'YogaOS — Studio Management & Class Conductor',
  description: 'Studio management and offline-first Automated Class Conductor for yoga studios and instructors',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-white text-stone-900 dark:bg-stone-950 dark:text-stone-100 antialiased transition-colors duration-200">
        <ThemeProvider>
          <AuthProvider>
            <NavHeader />
            <main className="container mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
