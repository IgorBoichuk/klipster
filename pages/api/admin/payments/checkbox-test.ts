import { adminApi } from '@/server/adminAuth';
import { testCheckbox } from '@/server/payments/checkbox';

// POST — перевірити вхід касира й стан зміни в Checkbox
export default adminApi({
	POST: () => testCheckbox(),
});
