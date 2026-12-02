import env from '#start/env'
import app from '@adonisjs/core/services/app'
import { defineConfig, services } from '@adonisjs/drive'

/**
 * Onde ficam os arquivos gerados (por enquanto, só o áudio).
 *
 * - `fs`: em desenvolvimento, no disco (`storage/`), servido pela própria API.
 * - `s3`: em produção. O disco do Railway é apagado a cada deploy, então os
 *   arquivos vão para um bucket S3-compatível (Cloudflare R2 ou o bucket do
 *   Railway).
 *
 * Os arquivos são privados e saem por link assinado, que expira: o áudio
 * vem dos textos de cada usuário, e o bucket não precisa ser público.
 */
const driveConfig = defineConfig({
  default: env.get('DRIVE_DISK', 'fs'),

  services: {
    fs: services.fs({
      location: app.makePath('storage'),
      serveFiles: true,
      routeBasePath: '/files',
      visibility: 'private',
      appUrl: env.get('APP_URL'),
    }),

    s3: services.s3({
      credentials: {
        accessKeyId: env.get('S3_ACCESS_KEY_ID', ''),
        secretAccessKey: env.get('S3_SECRET_ACCESS_KEY')?.release() ?? '',
      },
      endpoint: env.get('S3_ENDPOINT'),
      region: env.get('S3_REGION', 'auto'),
      bucket: env.get('S3_BUCKET', ''),
      visibility: 'private',
      // O R2 não tem ACL por objeto
      supportsACL: false,
    }),
  },
})

export default driveConfig

declare module '@adonisjs/drive/types' {
  export interface DriveDisks extends InferDriveDisks<typeof driveConfig> {}
}
