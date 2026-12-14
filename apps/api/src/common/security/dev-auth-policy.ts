/** Never return authentication secrets in a normal deployment. */
export function localAuthDebugEnabled(env:Record<string,string|undefined> = process.env):boolean {
 return env.NODE_ENV === 'development' && env.ALLOW_LOCAL_AUTH_DEBUG === 'true' && (!env.API_BIND_HOST || ['127.0.0.1','::1','localhost'].includes(env.API_BIND_HOST));
}
