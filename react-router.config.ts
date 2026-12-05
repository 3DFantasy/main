import type { Config } from '@react-router/dev/config'

export default {
    ssr: true,
    // TLS ends at the proxy, so react-router-serve sees http:// while browsers send
    // `Origin: https://3dfantasy.ca`; React Router >= 7.18 rejects that action POST with a 400.
    allowedActionOrigins: ['3dfantasy.ca', 'www.3dfantasy.ca'],
} satisfies Config
