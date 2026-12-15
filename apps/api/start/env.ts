/*
|--------------------------------------------------------------------------
| Environment variables service
|--------------------------------------------------------------------------
|
| The `Env.create` method creates an instance of the Env service. The
| service validates the environment variables and also cast values
| to JavaScript data types.
|
*/

import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  // Node
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string(),

  // App
  APP_KEY: Env.schema.secret(),
  APP_URL: Env.schema.string({ format: 'url', tld: false }),
  WEB_URL: Env.schema.string({ format: 'url', tld: false }),

  // Database
  DB_HOST: Env.schema.string({ format: 'host' }),
  DB_PORT: Env.schema.number(),
  DB_USER: Env.schema.string(),
  DB_PASSWORD: Env.schema.secret(),
  DB_DATABASE: Env.schema.string(),

  /*
  |----------------------------------------------------------
  | Variables for configuring the limiter package
  |----------------------------------------------------------
  */
  LIMITER_STORE: Env.schema.enum(['database', 'memory'] as const),

  /*
  |----------------------------------------------------------
  | Claude (Anthropic). Opcional: o core não depende dela, e a API
  | sobe e os testes rodam sem a chave.
  |----------------------------------------------------------
  */
  ANTHROPIC_API_KEY: Env.schema.secret.optional(),

  /*
  |----------------------------------------------------------
  | IA (fora do core): análise do sentido das marcas. Sem chave
  | do app nem do usuário, as marcas ficam "sem análise".
  |----------------------------------------------------------
  */
  AI_MODEL: Env.schema.string.optional(),
  AI_EFFORT: Env.schema.enum.optional(['low', 'medium', 'high', 'xhigh', 'max'] as const),
  AI_USD_PER_MTOK_INPUT: Env.schema.number.optional(),
  AI_USD_PER_MTOK_OUTPUT: Env.schema.number.optional(),
  AI_USER_DAILY_USD: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | ChatGPT (OpenAI). Opcional: chave do app, de reserva, para
  | quem escolheu o ChatGPT e não trouxe a própria chave.
  |----------------------------------------------------------
  */
  OPENAI_API_KEY: Env.schema.secret.optional(),
  OPENAI_MODEL: Env.schema.string.optional(),
  OPENAI_EFFORT: Env.schema.enum.optional(['low', 'medium', 'high', 'xhigh', 'max'] as const),
  OPENAI_USD_PER_MTOK_INPUT: Env.schema.number.optional(),
  OPENAI_USD_PER_MTOK_OUTPUT: Env.schema.number.optional(),
  AI_MONTHLY_USD: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Áudio. A chave da ElevenLabs aqui é a do app, de reserva: cada
  | usuário pode cadastrar a dele. Tudo opcional: sem chave, o front
  | usa a gravação humana e a voz do navegador.
  |----------------------------------------------------------
  */
  ELEVENLABS_API_KEY: Env.schema.secret.optional(),
  ELEVENLABS_USD_PER_1K_CHARS: Env.schema.number.optional(),
  TTS_USER_DAILY_CHARS: Env.schema.number.optional(),
  TTS_MONTHLY_CHARS: Env.schema.number.optional(),
  TTS_MAX_TEXT_CHARS: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Transcrição da resposta falada (ElevenLabs Scribe, a mesma
  | chave da voz). Limites da chave do app, em segundos de áudio.
  |----------------------------------------------------------
  */
  ELEVENLABS_STT_USD_PER_MINUTE: Env.schema.number.optional(),
  STT_USER_DAILY_SECONDS: Env.schema.number.optional(),
  STT_MONTHLY_SECONDS: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Nota de pronúncia (Azure Pronunciation Assessment, VUL-40).
  | Sem chave ou região, a nota não aparece. Limites da chave do
  | app, em segundos de áudio (o F0 grátis dá 5 h por mês).
  |----------------------------------------------------------
  */
  AZURE_SPEECH_KEY: Env.schema.secret.optional(),
  AZURE_SPEECH_REGION: Env.schema.string.optional(),
  AZURE_PRONUNCIATION_USD_PER_MINUTE: Env.schema.number.optional(),
  PRONUNCIATION_USER_DAILY_SECONDS: Env.schema.number.optional(),
  PRONUNCIATION_MONTHLY_SECONDS: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Arquivos (Drive): "fs" em desenvolvimento, "s3" em produção
  | (R2 ou o bucket do Railway)
  |----------------------------------------------------------
  */
  DRIVE_DISK: Env.schema.enum.optional(['fs', 's3'] as const),
  S3_ENDPOINT: Env.schema.string.optional({ format: 'url', tld: false }),
  S3_REGION: Env.schema.string.optional(),
  S3_BUCKET: Env.schema.string.optional(),
  S3_ACCESS_KEY_ID: Env.schema.string.optional(),
  S3_SECRET_ACCESS_KEY: Env.schema.secret.optional(),
})
