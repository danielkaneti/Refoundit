import { handleCrmRequest } from '../../../../server/crm/api.js';

// Session + CSRF checks already ran in functions/api/admin/_middleware.js.
export const onRequest = handleCrmRequest;
