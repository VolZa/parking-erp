const path = require('path');
const fs = require('node:fs');
const webpack = require('webpack');
const CopyPlugin = require('copy-webpack-plugin');
// package.json is the single source of the application version.
const APP_VERSION = require('./package.json').version;

// HtmlService serves HTML assets, so the browser bundle is embedded at build time.
class InlineClientHtmlPlugin {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('InlineClientHtmlPlugin', (compilation) => {
      const templatePath = path.resolve(__dirname, 'src/client/html/Index.html');
      compilation.fileDependencies.add(templatePath);
      compilation.fileDependencies.add(path.resolve(__dirname, 'package.json'));
      compilation.hooks.processAssets.tap(
        { name: 'InlineClientHtmlPlugin', stage: webpack.Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE },
        () => {
          const template = fs.readFileSync(templatePath, 'utf8').replace('<!-- APP_VERSION -->', 'v' + APP_VERSION);
          const marker = '<!-- CLIENT_SCRIPT -->';
          if (template.split(marker).length !== 2) {
            throw new Error('Index.html must contain exactly one CLIENT_SCRIPT marker');
          }
          const asset = compilation.getAsset('client.js');
          if (!asset) throw new Error('Client JavaScript bundle is missing');
          const script = asset.source.source().toString().replace(/<\/script/gi, '<\\/script');
          const html = template.replace(marker, () => `<script>\n${script}\n</script>`);
          compilation.emitAsset('Index.html', new webpack.sources.RawSource(html));
          compilation.deleteAsset('client.js');
        }
      );
    });
  }
}

const optimization = { minimize: false, splitChunks: false, runtimeChunk: false };
function typescriptRule(configFile) {
  return {
    test: /\.ts$/,
    use: { loader: 'ts-loader', options: { configFile: path.resolve(__dirname, configFile) } },
    exclude: /node_modules/
  };
}

module.exports = [
  {
    name: 'server',
    mode: 'production',
    target: ['web', 'es2019'],
    devtool: false,
    entry: './src/server/main.ts',
    output: {
      filename: 'Code.gs',
      path: path.resolve(__dirname, 'dist'),
      clean: true,
      library: { name: 'ParkingGasHandlers', type: 'var' }
    },
    resolve: { extensions: ['.ts', '.js'] },
    module: { rules: [typescriptRule('tsconfig.server.json')] },
    optimization,
    plugins: [
      new CopyPlugin({ patterns: [{ from: 'appsscript.json', to: 'appsscript.json' }] }),
      // GAS entrypoints must be declarations outside the webpack module scope.
      new webpack.BannerPlugin({
        raw: true,
        footer: true,
        entryOnly: true,
        banner: [
          'function doGet() { return ParkingGasHandlers.doGet(); }',
          'function testConnection() { return ParkingGasHandlers.testConnection(); }',
          'function getActiveEmployees() { return ParkingGasHandlers.getActiveEmployees(); }',
          'function getParkingSpotOccupancy() { return ParkingGasHandlers.getParkingSpotOccupancy(); }',
          'function getParkingSpots() { return ParkingGasHandlers.getParkingSpots(); }',
          'function getSpotRegistrationState(spotId, plate) { return ParkingGasHandlers.getSpotRegistrationState(spotId, plate); }',
          'function registerParkingOnSpot(payload, previousId, registrationId) { return ParkingGasHandlers.registerParkingOnSpot(payload, previousId, registrationId); }',
          'function getSpotRegistrationStatus(registrationId, previousId) { return ParkingGasHandlers.getSpotRegistrationStatus(registrationId, previousId); }',
          'function createParking(payload) { return ParkingGasHandlers.createParking(payload); }',
          'function updateParking(payload) { return ParkingGasHandlers.updateParking(payload); }',
          'function deleteParking(id) { return ParkingGasHandlers.deleteParking(id); }',
          'function checkoutParking(id) { return ParkingGasHandlers.checkoutParking(id); }',
          'function getRecentParkings() { var response = ParkingGasHandlers.getRecentParkings(); ParkingGasHandlers.logJournalReturn_(response, "getRecentParkings", "global-return"); return response; }',
          'function getParkingById(id) { return ParkingGasHandlers.getParkingById(id); }',
          'function getParkingForEdit(id) { return ParkingGasHandlers.getParkingForEdit(id); }',
          'function getRegistrationSuggestions(plateQuery, exactPlate) { return ParkingGasHandlers.getRegistrationSuggestions(plateQuery, exactPlate); }',
          'function searchParkings(plateQuery, filter, checkInDate, limit, offset, snapshot) { var response = ParkingGasHandlers.searchParkings(plateQuery, filter, checkInDate == null ? "" : checkInDate, limit == null ? undefined : limit, offset == null ? undefined : offset, snapshot == null ? undefined : snapshot); ParkingGasHandlers.logJournalReturn_(response.records, "searchParkings", "global-return"); return response; }'
        ].join('\n')
      })
    ]
  },
  {
    name: 'client',
    dependencies: ['server'],
    mode: 'production',
    target: ['web', 'es2019'],
    devtool: false,
    entry: './src/client/ts/main.ts',
    output: {
      filename: 'client.js',
      path: path.resolve(__dirname, 'dist'),
      // The server compiler cleans dist first; retain its Code.gs and manifest.
      clean: false
    },
    resolve: { extensions: ['.ts', '.js'] },
    module: { rules: [typescriptRule('tsconfig.client.json')] },
    optimization,
    plugins: [new InlineClientHtmlPlugin()]
  }
];
