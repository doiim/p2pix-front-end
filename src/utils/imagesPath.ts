// Every token icon, by lowercase file name: `tokens/<symbol>.{svg,png,webp}`.
// `?url` keeps SVGs as URLs instead of vite-svg-loader components.
const tokenIcons = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../assets/tokens/*.{svg,png,webp}', {
      eager: true,
      query: '?url',
      import: 'default',
    }),
  ).map(([path, url]) => [path.replace(/^.*\/|\.\w+$/g, ''), url]),
);

export const getNetworkImage = (networkName: string): string => {
  const normalizedName = networkName.toLowerCase().replace(/[^a-z0-9]/g, '-');
  return new URL(`../assets/networks/${normalizedName}.svg`, import.meta.url)
    .href;
};

export const getTokenImage = (tokenName: string): string =>
  tokenIcons[tokenName.toLowerCase()] ?? '';
