import { adminApi } from '@/server/adminAuth';
import { getReference } from '@/server/admin/reference';

export default adminApi({ GET: () => getReference() });
