import { permanentRedirect } from 'next/navigation';

// Колишня спільна сторінка: тепер «Каталог → Імпорт» і «Каталог → Експорт»
export default function ImportExportPage() {
	permanentRedirect('/admin/import');
}
