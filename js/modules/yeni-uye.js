/** Yeni üye sayfası ayrı duruyor (yeni-uye/index.html); eski #/yeni-uye bağlantıları oraya gider. */
export default {
  title: 'Yeni üye',
  render() { location.replace('yeni-uye/'); },
};
