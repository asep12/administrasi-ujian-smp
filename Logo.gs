const LOGO_SEKOLAH_BASE64 = '';

function _seedLogo(sheet) {
  if (sheet.getRange('A2').getDisplayValue()) return;
  sheet.getRange('A2').setValue(LOGO_SEKOLAH_BASE64);
}
