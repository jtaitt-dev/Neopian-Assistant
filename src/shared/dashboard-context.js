import {
  isOwnShopStockUrl,
  isKauvaraHaggleUrl,
  isKauvaraMagicShopUrl,
  isShopWizardUrl,
} from "./validation.js";

export function dashboardSectionForUrl(url) {
  if (isKauvaraMagicShopUrl(url) || isKauvaraHaggleUrl(url)) return "mainShop";
  if (isOwnShopStockUrl(url)) return "pricing";
  if (isShopWizardUrl(url)) return "buying";
  return "dailies";
}
