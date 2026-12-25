// Keep the allowlist restricted to the project's official hosting origins.
const publicOrigins=new Set([
 'https://gozie-chess.web.app',
 'https://gozie-chess.firebaseapp.com',
 'https://henrymeraldcompany-bit.github.io'
]);
export function originAllowed(req,env){
 const origin=req.headers.get('Origin');
 return publicOrigins.has(origin)||(env.TEST_MODE==='true'&&origin==='http://127.0.0.1:4173');
}
