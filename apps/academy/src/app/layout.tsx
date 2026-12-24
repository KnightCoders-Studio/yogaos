import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '../context/auth-context';
import { ThemeProvider } from '../context/theme-context';
import { AcademyAccess } from '../components/academy-access';
import { OwnerViewBar } from '../components/owner-view-bar';
import { NavHeader } from '../components/nav-header';
import { AcademyMain } from '../components/academy-main';

export const metadata: Metadata = {
  title: 'YogaOS Academy',
  description: 'Discover yoga classes, teacher training and teaching opportunities. Send an enquiry, or sign in if you are already a student.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-yoga-bg text-yoga-text dark:bg-stone-950 dark:text-stone-100 antialiased transition-colors duration-200">
        <ThemeProvider>
          <AuthProvider>
            <OwnerViewBar />
            <NavHeader />
            <AcademyMain><AcademyAccess>{children}</AcademyAccess></AcademyMain>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
