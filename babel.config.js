module.exports = function (api) {
  api.cache(true);
  return {
    presets: [['babel-preset-expo', { jsxImportSource: 'nativewind' }], 'nativewind/babel'],
    // Permite importar las migraciones .sql generadas por drizzle-kit
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
