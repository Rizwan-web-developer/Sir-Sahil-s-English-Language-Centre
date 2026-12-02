module.exports = {
  apps: [
    {
      name: "selc-web",
      script: "npm",
      args: "start",
      cwd: __dirname,
      env: { NODE_ENV: "production", PORT: 3000 },
    },
    {
      name: "selc-whatsapp-worker",
      script: "worker/whatsapp-worker.mjs",
      cwd: __dirname,
      interpreter: "node",
      env: { NODE_ENV: "production" },
      autorestart: true,
      max_restarts: 20,
      restart_delay: 5000,
    },
  ],
};