import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '../context/auth-context';
import { ThemeProvider } from '../context/theme-context';
import {AcademyAccess} from '../components/academy-access';
import { NavHeader } from '../components/nav-header';

export const metadata: Metadata = {
  title: 'YogaOS Academy',
  description: 'Discover yoga classes, teacher training and career opportunities. Manage your learning in your personal academy.',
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
            <main className="w-full px-3 py-4 sm:px-6 lg:px-8 sm:py-6"><AcademyAccess>{children}</AcademyAccess></main>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
