import type { Metadata } from 'next';
import './globals.css';
import './leo.css';
import { AuthProvider } from '../context/auth-context';
import { ThemeProvider } from '../context/theme-context';
import { ManagementBoundary } from '../components/management-boundary';
import { NavHeader } from '../components/nav-header';
import { LeoLauncher } from '../components/assistant/leo/LeoLauncher';

export const metadata: Metadata = {
  title: 'YogaOS Management',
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
            <ManagementBoundary>
            <main className="w-full px-3 py-4 sm:px-6 lg:px-8 sm:py-6">{children}</main>
            </ManagementBoundary>
            <LeoLauncher />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
