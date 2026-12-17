import prisma from '../../../prisma/lib/prisma';
import { decodeText } from '../html';
import { imageUrl } from '../catalog';
import { LANGUAGE_ID, toNumber } from './common';
import { getAdminCategories } from './categories';
import type { AdminReference } from '@/types/admin';
import { T } from '@/server/tables';

/** Довідники для форм адмінки: категорії, характеристики, виробники, статуси */
export const getReference = async (): Promise<AdminReference> => {
	const [categories, attributes, groups, manufacturers, stockStatuses] = await Promise.all([
		getAdminCategories(),
		prisma.$queryRaw<Array<{ id: number; name: string; groupId: number }>>`
			SELECT a.attribute_id AS id, ad.name, a.attribute_group_id AS groupId
			FROM ${T.attribute} a
			JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}`,
		prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT attribute_group_id AS id, name FROM ${T.attribute_group_description} WHERE language_id = ${LANGUAGE_ID}`,
		prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT manufacturer_id AS id, name FROM ${T.manufacturer} ORDER BY name`,
		prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT stock_status_id AS id, name FROM ${T.stock_status} WHERE language_id = ${LANGUAGE_ID} ORDER BY name`,
	]);

	const groupNames = new Map(groups.map(group => [toNumber(group.id), decodeText(group.name)]));
	return {
		categories,
		attributes: attributes
			.map(attribute => ({
				id: toNumber(attribute.id),
				name: decodeText(attribute.name),
				groupId: toNumber(attribute.groupId),
				groupName: groupNames.get(toNumber(attribute.groupId)) ?? '',
			}))
			.sort((a, b) => a.name.localeCompare(b.name, 'uk')),
		attributeGroups: [...groupNames].map(([id, name]) => ({ id, name })),
		manufacturers: manufacturers.map(item => ({ id: toNumber(item.id), name: decodeText(item.name) })),
		stockStatuses: stockStatuses.map(item => ({ id: toNumber(item.id), name: decodeText(item.name) })),
		imageBaseUrl: imageUrl('x')!.slice(0, -1),
	};
};
