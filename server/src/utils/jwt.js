import jwt from "jsonwebtoken";

export function signAccessToken(user, env) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
    },
    env.jwtSecret,
    {
      algorithm: "HS256",
      expiresIn: env.jwtExpiresIn,
    }
  );
}

export function verifyAccessToken(token, env) {
  return jwt.verify(token, env.jwtSecret, {
    algorithms: ["HS256"],
  });
}
