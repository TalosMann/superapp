process.env.TZ = 'Asia/Shanghai'

export default {
  esbuild: { jsx: 'automatic' },
  test: { include: ['src/**/*.test.{js,jsx}'] },
}
