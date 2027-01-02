// Prebundle lazy controls in dev to avoid a dependency reload mid-edit.
export default {
  build: {
    rollupOptions: {
      input: { main: "index.html", weekly: "weekly.html" },
      output: {
        // Cache React independently of changes to the planner and its controls.
        manualChunks: { runtime: ["react", "react-dom/client"] },
      },
    },
  },
  optimizeDeps: {
    include: [
      "react-aria-components",
      "@base-ui/react/select",
      "@base-ui/react/menu",
    ],
  },
};
