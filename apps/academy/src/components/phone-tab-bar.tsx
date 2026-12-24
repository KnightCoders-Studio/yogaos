import { LayoutDashboard, MessageSquare, ReceiptText, ShoppingBag, Wallet, type LucideIcon } from 'lucide-react';
import { StudentAvatar } from './student-avatar';

/** Which button of the bar an address belongs to, including the dashboard's own sections. */
function tabOf(href: string): string {
  const [path = '', hash = ''] = href.split('#');
  if (/shop/.test(hash)) return '/shop';
  if (/payment/.test(hash)) return '/payments';
  if (/account|profile/.test(hash)) return '/profile';
  return `/${path.split(/[/?]/)[1] ?? ''}`;
}

/** Bottom bar of the signed-in student and trainee pages on phones and tablets. */
export function PhoneTabBar({ home, activeHref, unreadChats, name, photo, onNavigate }: { home: string; activeHref: string; unreadChats: number; name: string; photo: string | null; onNavigate: (href: string) => void }) {
  const active = tabOf(activeHref);
  const tabs: { label: string; href: string; icon?: LucideIcon }[] = [
    { label: 'Dashboard', href: home, icon: LayoutDashboard },
    { label: 'Messages', href: '/chats', icon: MessageSquare },
    { label: 'Shop', href: '/shop', icon: ShoppingBag },
    { label: 'Payments', href: '/payments', icon: Wallet },
    { label: 'Receipts', href: '/receipts', icon: ReceiptText },
    { label: 'Profile', href: '/profile' },
  ];
  return <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-stone-800 dark:bg-stone-950 lg:hidden">
    <div className="mx-auto grid h-16 max-w-xl grid-cols-6">{tabs.map(({ label, href, icon: Icon }) => {
      const on = active === href, unread = href === '/chats' ? unreadChats : 0;
      return <button key={href} type="button" onClick={() => onNavigate(href)} aria-current={on ? 'page' : undefined} aria-label={unread ? `${label}, ${unread} unread` : label} className={`flex min-w-0 cursor-pointer flex-col items-center justify-center gap-1 text-[10px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/60 ${on ? 'text-emerald-700 dark:text-emerald-300' : 'text-stone-600 dark:text-stone-400'}`}>
        <span className={`relative inline-flex h-7 w-11 items-center justify-center rounded-full transition-colors ${on ? 'bg-emerald-100 dark:bg-emerald-950' : ''}`}>
          {Icon ? <Icon size={20} strokeWidth={on ? 2.4 : 2} aria-hidden="true" /> : <StudentAvatar name={name} photo={photo} className="h-6 w-6 text-[9px]" />}
          {unread > 0 && <span className="absolute -top-0.5 right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>}
        </span>
        <span>{label}</span>
      </button>;
    })}</div>
  </nav>;
}
