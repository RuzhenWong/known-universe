// Localisation of IAU planetary feature names (USGS Gazetteer). IAU names are official in their Latin/original
// form; Chinese gets the established translations for famous features, everything else keeps the IAU name
// plus a translated feature type.

const TYPE = {
  zh: {
    Crater: '撞击坑', Mare: '月海', Oceanus: '洋', Lacus: '湖', Sinus: '湾', Palus: '沼', Mons: '山', Montes: '山脉',
    Vallis: '谷', Planitia: '平原', Planum: '高原', Terra: '台地', Regio: '区', Chasma: '深谷', Rupes: '峭壁',
    Dorsum: '山脊', Fossa: '堑沟', Rima: '月溪', Catena: '坑链', Patera: '火山口', Tholus: '圆丘', Linea: '线纹',
    Sulcus: '沟槽', Facula: '亮斑', Macula: '暗斑', Chaos: '混杂地形', Mensa: '平顶山', Collis: '丘', Labyrinthus: '迷宫地形',
    Statio: '着陆站', Promontorium: '海角', Corona: '冕状地形', Fluctus: '流区', Flexus: '弧脊', Arcus: '弧形', Fretum: '海峡',
    Insula: '岛', Lingula: '舌状地', Scopulus: '断崖', Undae: '沙丘区', Virga: '色带', Astrum: '星状地形', Farrum: '饼状穹丘',
    Tessera: '镶嵌地块', 'Albedo Feature': '反照率特征', Cavus: '洼地', Serpens: '蛇形脊', Colles: '丘群', Mensae: '平顶山群',
  },
  es: {
    Crater: 'cráter', Mare: 'mar', Oceanus: 'océano', Lacus: 'lago', Sinus: 'bahía', Palus: 'pantano', Mons: 'monte', Montes: 'montes',
    Vallis: 'valle', Planitia: 'llanura', Planum: 'meseta', Terra: 'tierra alta', Regio: 'región', Chasma: 'cañón', Rupes: 'escarpe',
    Dorsum: 'dorsal', Fossa: 'fosa', Rima: 'rima', Catena: 'cadena de cráteres', Patera: 'pátera (cráter volcánico)', Tholus: 'domo',
    Linea: 'línea', Sulcus: 'surco', Facula: 'mancha brillante', Macula: 'mancha oscura', Chaos: 'terreno caótico', Mensa: 'mesa',
    Collis: 'colina', Statio: 'sitio de alunizaje', Promontorium: 'promontorio', Corona: 'corona',
  },
  en: {
    Crater: 'crater', Mare: 'mare (lava plain)', Oceanus: 'ocean (lava plain)', Lacus: 'lake (small lava plain)', Sinus: 'bay', Palus: 'marsh',
    Mons: 'mountain', Montes: 'mountain range', Vallis: 'valley', Planitia: 'lowland plain', Planum: 'plateau', Terra: 'highland',
    Regio: 'region', Chasma: 'canyon', Rupes: 'scarp', Dorsum: 'ridge', Fossa: 'trough', Rima: 'rille', Catena: 'crater chain',
    Patera: 'volcanic crater', Tholus: 'dome', Linea: 'lineament', Sulcus: 'grooves', Facula: 'bright spot', Macula: 'dark spot',
    Chaos: 'chaos terrain', Mensa: 'mesa', Collis: 'hill', Statio: 'landing site', Promontorium: 'cape', Corona: 'corona',
  },
};

// Established Chinese names (China National Committee for Terms in Sciences and Technologies / common usage).
const ZH = {
  moon: {
    'Oceanus Procellarum': '风暴洋', 'Mare Imbrium': '雨海', 'Mare Serenitatis': '澄海', 'Mare Tranquillitatis': '静海',
    'Mare Crisium': '危海', 'Mare Fecunditatis': '丰富海', 'Mare Nectaris': '酒海', 'Mare Nubium': '云海', 'Mare Humorum': '湿海',
    'Mare Frigoris': '冷海', 'Mare Vaporum': '汽海', 'Mare Insularum': '岛海', 'Mare Orientale': '东海', 'Mare Moscoviense': '莫斯科海',
    'Mare Australe': '南海', 'Mare Smythii': '史密斯海', 'Mare Marginis': '界海', 'Mare Undarum': '浪海', 'Mare Spumans': '泡海',
    'Mare Cognitum': '知海', 'Mare Ingenii': '智海', 'Sinus Iridum': '虹湾', 'Sinus Medii': '中央湾', 'Sinus Roris': '露湾',
    'Sinus Aestuum': '暑湾', 'Montes Apenninus': '亚平宁山脉', 'Montes Alpes': '阿尔卑斯山脉', 'Montes Caucasus': '高加索山脉',
    Tycho: '第谷撞击坑', Copernicus: '哥白尼撞击坑', Kepler: '开普勒撞击坑', Aristarchus: '阿利斯塔克撞击坑', Plato: '柏拉图撞击坑',
    Clavius: '克拉维乌斯撞击坑', Shackleton: '沙克尔顿撞击坑', 'Von Kármán': '冯·卡门撞击坑', Ptolemaeus: '托勒密撞击坑',
    'Statio Tranquillitatis': '静海基地（阿波罗 11 号）', 'Guang Han Gong': '广寒宫（嫦娥三号）', 'Statio Tianhe': '天河基地（嫦娥四号）',
  },
  mars: {
    'Olympus Mons': '奥林波斯山', 'Valles Marineris': '水手号峡谷', 'Hellas Planitia': '希腊平原', 'Utopia Planitia': '乌托邦平原',
    'Argyre Planitia': '阿耳古瑞平原', 'Arsia Mons': '阿尔西亚山', 'Pavonis Mons': '孔雀山', 'Ascraeus Mons': '艾斯克雷尔斯山',
    'Elysium Mons': '埃律西昂山', 'Syrtis Major Planum': '大瑟提斯高原', 'Acidalia Planitia': '阿西达利亚平原', 'Chryse Planitia': '克律塞平原',
    'Isidis Planitia': '伊西底斯平原', 'Meridiani Planum': '子午高原', 'Arabia Terra': '阿拉伯台地', 'Noachis Terra': '诺亚台地',
    'Tharsis Montes': '塔尔西斯山脉', 'Amazonis Planitia': '亚马孙平原', 'Vastitas Borealis': '北方荒原',
    Gale: '盖尔撞击坑（好奇号）', Jezero: '耶泽罗撞击坑（毅力号）', Gusev: '古谢夫撞击坑（勇气号）', Endeavour: '奋进撞击坑（机遇号）',
  },
  mercury: { Caloris: '卡路里盆地', 'Caloris Planitia': '卡路里平原' },
  venus: { 'Maxwell Montes': '麦克斯韦山脉', 'Ishtar Terra': '伊师塔台地', 'Aphrodite Terra': '阿佛洛狄忒台地' },
  pluto: { 'Sputnik Planitia': '斯普特尼克平原', 'Tombaugh Regio': '汤博区' },
};

export function featureName(lang, body, f) {
  const [name, , , , type] = f;
  if (lang === 'zh') {
    const z = ZH[body]?.[name];
    if (z) return z;
    // craters carry no descriptor in their IAU name ("Tycho"), other features do ("Mare Imbrium")
    if (type === 'Crater') return `${name} ${TYPE.zh.Crater}`;
    return name;
  }
  return name;
}

export function featureType(lang, type) {
  return (TYPE[lang] && TYPE[lang][type]) || TYPE.en[type] || type;
}
