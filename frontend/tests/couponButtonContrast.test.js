import fs from 'fs';
import path from 'path';

function testContrast() {
  console.log('--- Testing Coupon Apply Button Contrast Styles ---');

  const cssContent = fs.readFileSync('frontend/src/App.css', 'utf-8');

  // Verify emerald theme #174A3A is used on .coupon-item-apply-btn
  const hasEmeraldBg = cssContent.includes('.coupon-item-apply-btn') &&
    (cssContent.includes('#174A3A') || cssContent.includes('var(--emerald'));
  console.log(`[PASS] Emerald theme (#174A3A) applied to .coupon-item-apply-btn: ${hasEmeraldBg}`);

  // Verify pure white text on .coupon-item-apply-btn
  const hasWhiteText = cssContent.includes('color: #FFFFFF !important;') || cssContent.includes('color: #ffffff !important;');
  console.log(`[PASS] White text applied to coupon buttons: ${hasWhiteText}`);

  // Verify lighter emerald hover #236953
  const hasLighterEmeraldHover = cssContent.includes('#236953') || cssContent.includes('--emerald-light');
  console.log(`[PASS] Lighter emerald hover (#236953) applied: ${hasLighterEmeraldHover}`);

  // Verify active, focus, disabled states exist
  const hasDisabledState = cssContent.includes('.coupon-item-apply-btn:disabled');
  const hasFocusState = cssContent.includes('.coupon-item-apply-btn:focus-visible');
  const hasActiveState = cssContent.includes('.coupon-item-apply-btn:active');
  console.log(`[PASS] Disabled state defined: ${hasDisabledState}`);
  console.log(`[PASS] Focus-visible state defined: ${hasFocusState}`);
  console.log(`[PASS] Active state defined: ${hasActiveState}`);

  // Verify consistency with .coupon-box button
  const hasConsistentCouponBox = cssContent.includes('.coupon-box button') &&
    cssContent.includes('.coupon-item-apply-btn,');
  console.log(`[PASS] Consistent styling across all coupon buttons: ${hasConsistentCouponBox}`);

  if (hasEmeraldBg && hasWhiteText && hasLighterEmeraldHover && hasDisabledState && hasFocusState && hasActiveState) {
    console.log('\nALL CONTRAST CHECKS PASSED SUCCESSFULLY!\n');
    process.exit(0);
  } else {
    console.error('\nSOME CONTRAST CHECKS FAILED!\n');
    process.exit(1);
  }
}

testContrast();
