import { useMemo } from 'react';
import { fetchCategories } from '@/helpers/api';
import { useRequest } from './useRequest';

/**
 * Категорії з OpenCart:
 * - sections — кореневі розділи (parentId = 0);
 * - filteredCategories — підкатегорії вибраного розділу, або всі категорії першого рівня.
 */
const useCategories = (sectionSlug: string | null = null) => {
	const { data, isLoading, error } = useRequest(() => fetchCategories(), []);

	return useMemo(() => {
		const categories = data ?? [];
		const sections = categories.filter(category => category.level === 0);
		const selectedSection = sections.find(section => section.slug === sectionSlug) ?? null;
		const filteredCategories = selectedSection
			? categories.filter(category => category.parentId === selectedSection.id)
			: categories.filter(category => category.level === 1);

		return { categories, sections, selectedSection, filteredCategories, isLoading, error };
	}, [data, sectionSlug, isLoading, error]);
};

export default useCategories;
