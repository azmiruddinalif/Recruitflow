// Vercel Function entry for the RecruitFlow API.
// The TypeScript source is compiled by `npm run build:api` (see vercel.json),
// so this only forwards to the compiled serverless handler.
module.exports = require('../dist/src/serverless.js').default;
