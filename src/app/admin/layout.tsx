import type { Metadata } from 'next';
import { AdminShell } from '@/shared/admin/AdminShell';

export const metadata: Metadata = {
	title: 'Адмінка — Klipster',
	robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
	return <AdminShell>{children}</AdminShell>;
}
