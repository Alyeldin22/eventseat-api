import { type RequestHandler, Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import type { JsonSchema } from './jsonSchema.js';

export const DOCS_PATH = '/api/docs';
export const OPENAPI_JSON = 'openapi.json';

/**
 * Interactive API reference: Swagger UI at `/api/docs` and the raw document at
 * `/api/docs/openapi.json` (for client generators and contract tests). The UI
 * is served from this origin, so the default Helmet CSP keeps working.
 */
export function docsRoutes(document: JsonSchema): Router {
  const router = Router();
  const serveJson: RequestHandler = (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(document);
  };
  router.get(`/${OPENAPI_JSON}`, serveJson);
  router.use(
    '/',
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      customSiteTitle: 'EventSeat API reference',
      swaggerOptions: { url: `${DOCS_PATH}/${OPENAPI_JSON}`, persistAuthorization: true },
    }),
  );
  return router;
}
