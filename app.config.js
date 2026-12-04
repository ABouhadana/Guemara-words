// Pour GitHub Pages, l'app vit sous /<nom-du-dépôt>/ : EXPO_BASE_URL est fourni par le workflow.
module.exports = ({ config }) => ({
  ...config,
  web: { ...config.web, output: 'single' },
  experiments: { ...config.experiments, baseUrl: process.env.EXPO_BASE_URL || '' },
});
