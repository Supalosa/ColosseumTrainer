import react from '@vitejs/plugin-react'

export default {
  // Relative, so that the build works from any folder.
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  // The solver itself lives in ../src/solver.
  server: { fs: { allow: ['..'] } },
}
