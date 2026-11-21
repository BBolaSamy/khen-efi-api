import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { ErrorBodyDto } from '../errors/error-body';

const ERROR_REF = { $ref: '#/components/schemas/ErrorBodyDto' };
const METHODS = ['get', 'put', 'post', 'delete', 'patch'] as const;

/** The contract, generated from controllers and DTOs. Never written by hand. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Spiritual Core API')
    .setDescription(
      'The one API of the Core. Conventions: errors share one shape (ErrorBodyDto), ' +
        'writes carry op_id, days are YYYY-MM-DD in Africa/Cairo. See docs/api-conventions.md.',
    )
    .setVersion('1')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    extraModels: [ErrorBodyDto],
    operationIdFactory: (controller, method) =>
      `${controller.replace(/Controller$/, '')}_${method}`,
  });
  addErrorResponses(document);
  return document;
}

/** Every /v1 operation documents the shared error shape for 4XX and 5XX answers. */
function addErrorResponses(document: OpenAPIObject): void {
  for (const [path, item] of Object.entries(document.paths)) {
    if (!path.startsWith('/v1/')) continue;
    for (const method of METHODS) {
      const operation = item[method];
      if (!operation) continue;
      for (const status of ['4XX', '5XX']) {
        operation.responses[status] ??= {
          description: 'Error in the shared shape',
          content: { 'application/json': { schema: ERROR_REF } },
        };
      }
    }
  }
}
