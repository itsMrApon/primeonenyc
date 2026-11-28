// Added by npx @sts-ai/cli init. The site key is publishable: it only works on the
// website addresses allowed in sts-ai, so it is fine in client code.
import { createStsPlugin } from '@sts-ai/sdk/vue'

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.use(
    createStsPlugin({
      apiBase: 'https://sudotechserve.com',
      siteKey: 'sts_pk_live_hnSpBRmJvFdo8RnMsA87NHjBkLpRWZGt',
    }),
  )
})
