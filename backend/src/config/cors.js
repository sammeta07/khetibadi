const mobileOrigins = [
  "https://localhost",
  "capacitor://localhost",
  "http://localhost",
];

export function createCorsOptions(configuredOrigins) {
  return {
    credentials: true,
    origin: (origin, callback) => {
      callback(
        null,
        origin === undefined
          ? true
          : isCorsOriginAllowed(origin, configuredOrigins)
            ? origin
            : false,
      );
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Apollo-Require-Preflight",
    ],
    preflight: true,
    optionsSuccessStatus: 204,
  };
}

export function isCorsOriginAllowed(origin, configuredOrigins) {
  return (
    origin === undefined ||
    new Set([...configuredOrigins, ...mobileOrigins]).has(origin)
  );
}
