import brlaIcon from '@/assets/brla.png';

/** Token icons shipped as raster files rather than SVG. */
const rasterIcons: Record<string, string> = { BRLA: brlaIcon };

export const getNetworkImage = (networkName: string): string => {
  const normalizedName = networkName.toLowerCase().replace(/[^a-z0-9]/g, '-');
  return new URL(`../assets/networks/${normalizedName}.svg`, import.meta.url)
    .href;
};

export const getTokenImage = (tokenName: string): string =>
  rasterIcons[tokenName.toUpperCase()] ??
  new URL(`../assets/tokens/${tokenName.toLowerCase()}.svg`, import.meta.url)
    .href;
