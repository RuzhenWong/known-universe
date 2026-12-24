// Beyond the Milky Way: the Local Group, nearby clusters, Laniakea, the cosmic web and the observable universe.
// Positions of everything with a name are measured (catalogue direction and distance). The unnamed points between them and
// the flow lines are generated to show the pattern, and the site says so. Texts are [中文, English, español].
// Frame and unit as in the star map: heliocentric equatorial, light years; world = (x, z, −y).
import * as THREE from 'three';
import { rng } from './astro.js';
import { galToEq, raDecToEq, R0_LY } from './galaxy.js';

const MLY = 1e6, RAD = Math.PI / 180;
const world = (e) => new THREE.Vector3(e[0], e[2], -e[1]);

// ---------------------------------------------------------------- cosmology (Planck 2018: H0 = 67.7, Ωm = 0.311, flat)
const H0 = 67.7, OM = 0.311, OR = 9.1e-5, OL = 1 - OM - OR;
const HUBBLE_LY = 299792.458 / H0 * 3.261564e6, HUBBLE_GYR = 977.8 / H0;
const E = (z) => Math.sqrt(OM * (1 + z) ** 3 + OR * (1 + z) ** 4 + OL);
/** Comoving distance (light years) and lookback time (billion years) of redshift z. */
export function cosmology(z) {
  const n = 600, m = Math.log(1 + z); let d = 0, t = 0;
  for (let k = 0; k < n; k++) { const x = Math.exp((k + 0.5) / n * m), e = E(x - 1); d += x / e; t += 1 / e; }
  return { d: HUBBLE_LY * d * m / n, t: HUBBLE_GYR * t * m / n };
}
function zOfLookback(t) { let a = 0, b = 1100; for (let k = 0; k < 60; k++) { const c = (a + b) / 2; if (cosmology(c).t < t) a = c; else b = c; } return a; }
export const HORIZON_LY = 46.5e9;     // particle horizon
const CMB = cosmology(1090);

// ---------------------------------------------------------------- the Local Group and its neighbours
// [id, RA°, Dec°, distance ly, type s spiral / e elliptical or spheroidal / i irregular, diameter ly, name, group, tilt°, position angle°]
// Distances: McConnachie 2012 (AJ 144, 4) and updates, rounded; group: m = Milky Way satellite, a = Andromeda satellite, l = other member, n = outside
const G = [
  ['sgr_dw', 283.83, -30.55, 85e3, 'e', 10000, ['人马座矮椭球星系', 'Sagittarius Dwarf', 'Enana de Sagitario'], 'm'],
  ['umi', 227.29, 67.22, 248e3, 'e', 2000, ['小熊座矮星系', 'Ursa Minor Dwarf', 'Enana de la Osa Menor'], 'm'],
  ['draco', 260.05, 57.92, 248e3, 'e', 1800, ['天龙座矮星系', 'Draco Dwarf', 'Enana de Draco'], 'm'],
  ['sculptor', 15.04, -33.71, 280e3, 'e', 3000, ['玉夫座矮星系', 'Sculptor Dwarf', 'Enana del Escultor'], 'm'],
  ['sextans', 153.26, -1.61, 280e3, 'e', 5000, ['六分仪座矮星系', 'Sextans Dwarf', 'Enana del Sextante'], 'm'],
  ['carina_dw', 100.4, -50.97, 344e3, 'e', 1800, ['船底座矮星系', 'Carina Dwarf', 'Enana de Carina'], 'm'],
  ['crater2', 177.31, -18.41, 383e3, 'e', 7000, ['巨爵座 II', 'Crater II', 'Cráter II'], 'm'],
  ['fornax_dw', 40.0, -34.45, 479e3, 'e', 6000, ['天炉座矮星系', 'Fornax Dwarf', 'Enana de Fornax'], 'm'],
  ['cvn1', 202.01, 33.56, 711e3, 'e', 3600, ['猎犬座 I', 'Canes Venatici I', 'Canes Venatici I'], 'm'],
  ['leo2', 168.37, 22.15, 760e3, 'e', 1400, ['狮子座 II', 'Leo II', 'Leo II'], 'm'],
  ['leo1', 152.12, 12.31, 828e3, 'e', 2000, ['狮子座 I', 'Leo I', 'Leo I'], 'm'],
  ['phoenix', 27.78, -44.44, 1.35e6, 'i', 3000, ['凤凰座矮星系', 'Phoenix Dwarf', 'Enana del Fénix'], 'l'],
  ['ngc6822', 296.24, -14.8, 1.5e6, 'i', 7000, ['巴纳德星系 NGC 6822', "Barnard's Galaxy NGC 6822", 'Galaxia de Barnard NGC 6822'], 'l'],
  ['ngc185', 9.74, 48.34, 2.01e6, 'e', 8000, ['NGC 185', 'NGC 185', 'NGC 185'], 'a'],
  ['ngc147', 8.3, 48.51, 2.2e6, 'e', 10000, ['NGC 147', 'NGC 147', 'NGC 147'], 'a'],
  ['m32', 10.674, 40.865, 2.63e6, 'e', 6500, ['M32', 'M32', 'M32'], 'a'],
  ['m110', 10.092, 41.685, 2.69e6, 'e', 17000, ['M110', 'M110', 'M110'], 'a'],
  ['and1', 11.42, 38.04, 2.43e6, 'e', 3000, ['仙女座 I', 'Andromeda I', 'Andrómeda I'], 'a'],
  ['and2', 19.12, 33.42, 2.13e6, 'e', 3600, ['仙女座 II', 'Andromeda II', 'Andrómeda II'], 'a'],
  ['and3', 8.89, 36.5, 2.44e6, 'e', 2500, ['仙女座 III', 'Andromeda III', 'Andrómeda III'], 'a'],
  ['and7', 351.63, 50.68, 2.49e6, 'e', 3500, ['仙女座 VII', 'Andromeda VII', 'Andrómeda VII'], 'a'],
  ['lgs3', 15.98, 21.88, 2.51e6, 'i', 2000, ['双鱼座矮星系', 'Pisces Dwarf', 'Enana de Piscis'], 'a'],
  ['ic10', 5.07, 59.3, 2.59e6, 'i', 5000, ['IC 10', 'IC 10', 'IC 10'], 'a'],
  ['ic1613', 16.2, 2.12, 2.46e6, 'i', 10000, ['IC 1613', 'IC 1613', 'IC 1613'], 'l'],
  ['cetus', 6.55, -11.04, 2.46e6, 'e', 3000, ['鲸鱼座矮星系', 'Cetus Dwarf', 'Enana de la Ballena'], 'l'],
  ['leo_a', 149.86, 30.75, 2.6e6, 'i', 3500, ['狮子座 A', 'Leo A', 'Leo A'], 'l'],
  ['tucana', 340.46, -64.42, 2.89e6, 'e', 2000, ['杜鹃座矮星系', 'Tucana Dwarf', 'Enana del Tucán'], 'l'],
  ['pegasus', 352.15, 14.74, 3.0e6, 'i', 5000, ['飞马座矮星系', 'Pegasus Dwarf', 'Enana de Pegaso'], 'l'],
  ['wlm', 0.49, -15.46, 3.04e6, 'i', 8000, ['WLM 星系', 'WLM', 'WLM'], 'l'],
  ['sag_dirr', 292.5, -17.68, 3.48e6, 'i', 3000, ['人马座不规则矮星系', 'Sagittarius Irregular', 'Irregular de Sagitario'], 'l'],
  ['aquarius', 311.72, -12.85, 3.5e6, 'i', 3000, ['宝瓶座矮星系', 'Aquarius Dwarf', 'Enana de Acuario'], 'l'],
  ['ngc3109', 150.78, -26.16, 4.24e6, 'i', 25000, ['NGC 3109', 'NGC 3109', 'NGC 3109'], 'n', 75, 93],
  ['antlia_dw', 151.02, -27.33, 4.4e6, 'i', 3000, ['唧筒座矮星系', 'Antlia Dwarf', 'Enana de Antlia'], 'n'],
  ['sextans_b', 150.0, 5.33, 4.65e6, 'i', 7000, ['六分仪座 B', 'Sextans B', 'Sextante B'], 'n'],
  ['sextans_a', 152.75, -4.69, 4.67e6, 'i', 7000, ['六分仪座 A', 'Sextans A', 'Sextante A'], 'n'],
  ['ngc253', 11.89, -25.29, 11.4e6, 's', 90000, ['玉夫座星系 NGC 253', 'Sculptor Galaxy NGC 253', 'Galaxia del Escultor NGC 253'], 'n', 78, 52],
  ['m82', 148.97, 69.68, 11.5e6, 'i', 40000, ['雪茄星系 M82', 'Cigar Galaxy M82', 'Galaxia del Cigarro M82'], 'n', 78, 65],
  ['ic342', 56.7, 68.1, 10.7e6, 's', 65000, ['IC 342', 'IC 342', 'IC 342'], 'n', 31, 40],
  ['ngc4945', 196.36, -49.47, 11.7e6, 's', 70000, ['NGC 4945', 'NGC 4945', 'NGC 4945'], 'n', 78, 43],
  ['m83', 204.25, -29.87, 15e6, 's', 55000, ['南风车星系 M83', 'Southern Pinwheel M83', 'Molinillo Austral M83'], 'n', 24, 45],
  ['m106', 184.74, 47.3, 24e6, 's', 130000, ['M106', 'M106', 'M106'], 'n', 68, 150],
  ['ngc891', 35.64, 42.35, 30e6, 's', 100000, ['NGC 891', 'NGC 891', 'NGC 891'], 'n', 88, 22],
  ['m74', 24.17, 15.78, 32e6, 's', 95000, ['幻影星系 M74', 'Phantom Galaxy M74', 'Galaxia Fantasma M74'], 'n', 7, 25],
  ['ngc1300', 49.92, -19.41, 61e6, 's', 110000, ['棒旋星系 NGC 1300', 'Barred spiral NGC 1300', 'Espiral barrada NGC 1300'], 'n', 48, 105],
];

// ---------------------------------------------------------------- clusters, walls and voids
// [id, RA°, Dec°, distance Mly, points, radius Mly, name or null, text]
const N = [
  ['sculptor_g', 11.9, -25.3, 12, 14, 5], ['m81_g', 149, 69, 12, 16, 3], ['cen_g', 202, -40, 14, 22, 5], ['cvn_g', 190, 41, 17, 26, 6], ['m101_g', 210.8, 54.3, 22, 10, 3], ['leo_g', 170, 13, 34, 26, 4],
  ['uma', 178, 49, 60, 60, 9], ['dorado', 64, -55, 59, 40, 7],
  ['virgo', 187.71, 12.39, 54, 420, 7, ['室女座星系团', 'Virgo Cluster', 'Cúmulo de Virgo'], ['离我们最近的大型星系团，有 1300 个以上成员，中心是 M87，那里的黑洞第一个被拍到影子。', 'The nearest big cluster: more than 1,300 galaxies around M87, home of the first black hole ever imaged.', 'El gran cúmulo más cercano: más de 1300 galaxias en torno a M87, cuyo agujero negro fue el primero en ser fotografiado.']],
  ['fornax', 54.62, -35.45, 63, 130, 4, ['天炉座星系团', 'Fornax Cluster', 'Cúmulo de Fornax'], ['小而紧密的邻近星系团，在室女座星系团的另一个方向。', 'A small, tight neighbour in another direction from Virgo.', 'Un vecino pequeño y compacto, en otra dirección que Virgo.']],
  ['eridanus', 52.5, -21.5, 75, 80, 8], ['antlia', 157.5, -35.3, 130, 130, 6, ['唧筒座星系团', 'Antlia Cluster', 'Cúmulo de Antlia'], ['离长蛇座星系团不远的较小星系团。', 'A smaller cluster not far from Hydra.', 'Un cúmulo menor, no lejos de Hidra.']],
  ['hydra', 159.18, -27.53, 180, 230, 7, ['长蛇座星系团', 'Hydra Cluster', 'Cúmulo de Hidra'], ['拉尼亚凯亚里的大星系团之一，也叫阿贝尔 1060。', 'One of the large clusters of Laniakea, also called Abell 1060.', 'Uno de los grandes cúmulos de Laniakea, también llamado Abell 1060.']],
  ['centaurus', 192.2, -41.31, 170, 280, 8, ['半人马座星系团', 'Centaurus Cluster', 'Cúmulo de Centauro'], ['从我们到巨引源路上的大星系团，也叫阿贝尔 3526。', 'A large cluster on the way from us to the Great Attractor, also called Abell 3526.', 'Un gran cúmulo de camino al Gran Atractor, también llamado Abell 3526.']],
  ['norma', 243.59, -60.87, 220, 420, 9, ['巨引源 · 矩尺座星系团', 'Great Attractor · Norma Cluster', 'Gran Atractor · Cúmulo de Norma'], ['拉尼亚凯亚里的星系，包括银河系，扣除宇宙膨胀后都在朝这一带运动。它躲在银河系的尘埃带后面，很难看清。', 'Once cosmic expansion is taken out, the galaxies of Laniakea, ours included, drift towards this region. It hides behind the dust of the Milky Way.', 'Descontada la expansión cósmica, las galaxias de Laniakea, incluida la nuestra, se mueven hacia aquí. Se oculta tras el polvo de la Vía Láctea.']],
  ['pavo', 281.8, -63.3, 200, 220, 14, ['孔雀–印第安超星系团', 'Pavo–Indus', 'Pavo–Indus'], ['现在被认为是拉尼亚凯亚的一部分。', 'Now counted as part of Laniakea.', 'Hoy se considera parte de Laniakea.']],
  ['ophiuchus', 258.11, -23.37, 390, 260, 8, ['蛇夫座星系团', 'Ophiuchus Cluster', 'Cúmulo de Ofiuco'], ['位于银河系中心方向背后的大质量星系团。', 'A massive cluster behind the direction of the Galactic Centre.', 'Un cúmulo masivo detrás de la dirección del centro galáctico.']],
  ['perseus', 49.95, 41.51, 240, 460, 9, ['英仙座星系团', 'Perseus Cluster', 'Cúmulo de Perseo'], ['英仙–双鱼超星系团的核心，X 射线最亮的星系团，里面充满几千万度的热气体。', 'Heart of the Perseus–Pisces supercluster and the brightest cluster in X-rays, filled with gas at tens of millions of degrees.', 'Corazón del supercúmulo Perseo–Piscis y el cúmulo más brillante en rayos X, lleno de gas a decenas de millones de grados.']],
  ['a262', 28.19, 36.15, 230, 160, 7], ['n507', 20.9, 33.25, 225, 130, 7], ['pisces', 17.4, 32.4, 225, 150, 8, ['双鱼座链', 'Pisces chain', 'Cadena de Piscis'], ['英仙–双鱼超星系团的长链，跨越 2 亿多光年。', 'The long chain of the Perseus–Pisces supercluster, more than 200 million light years across.', 'La larga cadena del supercúmulo Perseo–Piscis, de más de 200 millones de años luz.']], ['peg1', 350.1, 8.2, 200, 110, 9],
  ['leo_cl', 176.15, 19.77, 310, 260, 7, ['狮子座星系团', 'Leo Cluster', 'Cúmulo de Leo'], ['和后发座星系团相连，同属后发座超星系团。', 'Joined to the Coma Cluster in the Coma supercluster.', 'Unido al cúmulo de Coma en el supercúmulo de Coma.']],
  ['coma', 194.95, 27.98, 321, 560, 9, ['后发座星系团', 'Coma Cluster', 'Cúmulo de Coma'], ['有 1000 个以上成员的致密星系团。1933 年兹威基在这里最早发现了暗物质存在的迹象。', 'A dense cluster of over 1,000 galaxies, where Fritz Zwicky found the first hint of dark matter in 1933.', 'Un cúmulo denso de más de 1000 galaxias, donde Fritz Zwicky halló en 1933 el primer indicio de materia oscura.']],
  ['a2199', 247.16, 39.55, 420, 260, 9], ['hercules', 241.15, 17.75, 500, 420, 14, ['武仙座超星系团', 'Hercules Supercluster', 'Supercúmulo de Hércules'], ['和后发座超星系团一起，组成 1989 年发现的 CfA2 巨墙。', 'With Coma it makes up the CfA2 Great Wall, discovered in 1989.', 'Con Coma forma la Gran Muralla CfA2, descubierta en 1989.']],
  ['shapley', 202, -31.5, 650, 820, 20, ['沙普利超星系团', 'Shapley Supercluster', 'Supercúmulo de Shapley'], ['近处宇宙里最密集的星系聚集区，连拉尼亚凯亚整体也在朝它的方向移动。', 'The densest gathering of galaxies in the nearby universe; Laniakea as a whole drifts its way.', 'La mayor concentración de galaxias del universo cercano; Laniakea entera se mueve hacia ella.']],
  ['horologium', 49, -50, 850, 420, 40, ['时钟座超星系团', 'Horologium Supercluster', 'Supercúmulo de Horologium'], ['邻近宇宙中最大的超星系团之一，跨度约 5 亿光年。', 'One of the largest superclusters nearby, about 500 million light years long.', 'Uno de los mayores supercúmulos cercanos, de unos 500 millones de años luz.']],
  ['uma_sc', 177, 55, 790, 260, 25], ['corbor', 230.6, 27.7, 1010, 380, 22, ['北冕座超星系团', 'Corona Borealis Supercluster', 'Supercúmulo de Corona Boreal'], ['由多个阿贝尔星系团紧密聚在一起，正在互相吸引靠拢。', 'Several Abell clusters packed together and falling towards one another.', 'Varios cúmulos Abell muy juntos que caen unos hacia otros.']],
];
const LINKS = [['virgo', 'centaurus', 150], ['centaurus', 'norma', 170], ['centaurus', 'hydra', 130], ['hydra', 'antlia', 60], ['antlia', 'virgo', 90], ['pavo', 'norma', 170], ['fornax', 'eridanus', 50], ['fornax', 'dorado', 30], ['eridanus', 'virgo', 50], ['uma', 'virgo', 70],
  ['cvn_g', 'virgo', 30], ['leo_g', 'virgo', 30], ['cen_g', 'virgo', 24], ['norma', 'ophiuchus', 90], ['pisces', 'n507', 70], ['n507', 'a262', 70], ['a262', 'perseus', 110], ['pisces', 'peg1', 120], ['leo_cl', 'coma', 190], ['coma', 'a2199', 190], ['a2199', 'hercules', 170], ['coma', 'hercules', 160],
  ['leo_cl', 'virgo', 50], ['shapley', 'centaurus', 170], ['shapley', 'hydra', 90], ['perseus', 'uma_sc', 110], ['hercules', 'corbor', 200], ['uma_sc', 'corbor', 130], ['horologium', 'pavo', 110], ['uma_sc', 'leo_cl', 90]];
const VOIDS = [
  ['local_void', 279, 18, 75, 62, ['本地空洞', 'Local Void', 'Vacío Local'], ['紧挨着本星系群的空旷区域，直径至少 1.5 亿光年，里面几乎没有星系。', 'An almost empty region right next to the Local Group, at least 150 million light years across.', 'Una región casi vacía junto al Grupo Local, de al menos 150 millones de años luz.']],
  ['bootes', 222.5, 46, 700, 165, ['牧夫座空洞', 'Boötes Void', 'Vacío de Bootes'], ['直径约 3.3 亿光年，里面只找到几十个星系。', 'About 330 million light years across, with only a few dozen galaxies found inside.', 'Unos 330 millones de años luz, con solo unas decenas de galaxias en su interior.']],
];
/** Far landmarks by redshift: [id, RA, Dec, z, name, text] */
const FAR = [
  ['sloan_wall', 190, 2, 0.078, ['斯隆长城', 'Sloan Great Wall', 'Gran Muralla Sloan'], ['由星系组成的巨大墙状结构，长约 13.8 亿光年，2003 年由斯隆数字巡天发现。', 'A wall of galaxies about 1.4 billion light years long, found by the Sloan survey in 2003.', 'Un muro de galaxias de unos 1400 millones de años luz, hallado por el sondeo Sloan en 2003.']],
  ['saraswati', 355, 0, 0.28, ['萨拉斯瓦蒂超星系团', 'Saraswati Supercluster', 'Supercúmulo Saraswati'], ['跨度约 6.5 亿光年，2017 年公布。', 'About 650 million light years across, announced in 2017.', 'De unos 650 millones de años luz, anunciado en 2017.']],
  ['boss_wall', 162, 52, 0.47, ['BOSS 长城', 'BOSS Great Wall', 'Gran Muralla BOSS'], ['已知最大的超星系团系统之一，跨度约 10 亿光年。', 'One of the largest supercluster systems known, about a billion light years across.', 'Uno de los mayores sistemas de supercúmulos, de unos mil millones de años luz.']],
  ['3c273', 187.28, 2.05, 0.158, ['类星体 3C 273', 'Quasar 3C 273', 'Cuásar 3C 273'], ['第一个被认出的类星体，也是天空中最亮的一个，由超大质量黑洞吞食气体发光。', 'The first quasar recognised and the brightest in the sky, powered by a supermassive black hole.', 'El primer cuásar reconocido y el más brillante del cielo, alimentado por un agujero negro supermasivo.']],
  ['j1120', 170.01, 6.69, 7.08, ['类星体 J1120+0641', 'Quasar J1120+0641', 'Cuásar J1120+0641'], ['发光时宇宙只有约 7.5 亿岁，却已经有了 10 亿倍太阳质量级的黑洞。', 'Shining when the universe was about 750 million years old, already with a black hole of roughly a billion solar masses.', 'Brillaba cuando el universo tenía unos 750 millones de años, ya con un agujero negro de unos mil millones de soles.']],
  ['gsz14', 53.08, -27.86, 14.18, ['JADES-GS-z14-0', 'JADES-GS-z14-0', 'JADES-GS-z14-0'], ['韦布望远镜找到的极早期星系，光出发时大爆炸才过去约 3 亿年。', 'A very early galaxy found by the Webb telescope: its light left about 300 million years after the Big Bang.', 'Una galaxia muy temprana hallada por el Webb: su luz partió unos 300 millones de años después del Big Bang.']],
];

/** Steps of the ladder: camera distance (ly) that frames the scale, direction to look from, texts. */
export const STAGES = [
  { id: 'near', d: 190, from: 0, name: ['太阳邻域', 'Our neighbourhood', 'Vecindario solar'], size: ['半径 120 光年', '120 light years in radius', '120 años luz de radio'],
    text: ['太阳周围 120 光年内的真实恒星，本站的星表就到这个范围。', 'The real stars within 120 light years of the Sun: the reach of this site\'s catalogue.', 'Las estrellas reales a menos de 120 años luz del Sol: el alcance del catálogo de este sitio.'] },
  { id: 'mw', d: 118000, from: 78000, name: ['银河系', 'Milky Way', 'Vía Láctea'], size: ['恒星盘直径约 10 万光年', 'about 100,000 light years across', 'unos 100 000 años luz de diámetro'],
    text: ['我们的星系，有 1000 亿到 4000 亿颗恒星。点击旋臂的名字可以看它的资料。旋臂中心线的实线部分有实测数据，虚线是外推。', 'Our galaxy, with 100 to 400 billion stars. Click the name of an arm to read about it. Solid centre lines are measured, dashed ones extrapolated.', 'Nuestra galaxia, con entre 100 000 y 400 000 millones de estrellas. Pulsa el nombre de un brazo para saber más. Líneas continuas: medidas; discontinuas: extrapoladas.'] },
  { id: 'lg', d: 7.2e6, name: ['本星系群', 'Local Group', 'Grupo Local'], size: ['直径约 1000 万光年', 'about 10 million light years across', 'unos 10 millones de años luz'],
    text: ['银河系、仙女座星系和三角座星系，加上几十个矮星系，被引力束缚在一起。这里的每个星系都在真实的方向和距离上。', 'The Milky Way, Andromeda and Triangulum with dozens of dwarf galaxies, bound together by gravity. Every galaxy here is at its true direction and distance.', 'La Vía Láctea, Andrómeda y el Triángulo con decenas de galaxias enanas, unidas por la gravedad. Cada galaxia está en su dirección y distancia reales.'] },
  { id: 'virgo', d: 1.7e8, name: ['室女座超星系团', 'Virgo Supercluster', 'Supercúmulo de Virgo'], size: ['直径约 1.1 亿光年', 'about 110 million light years across', 'unos 110 millones de años luz'],
    text: ['也叫本超星系团，以室女座星系团为中心，本星系群在它的边缘。有名字的星系团位置真实，周围的小点是示意。', 'Also called the Local Supercluster: the Virgo Cluster at its heart, the Local Group near the edge. Named clusters are at their real positions; the small points around them are illustrative.', 'También llamado Supercúmulo Local: el cúmulo de Virgo en el centro y el Grupo Local cerca del borde. Los cúmulos con nombre están en su posición real; los puntos pequeños son ilustrativos.'] },
  { id: 'laniakea', d: 9.5e8, name: ['拉尼亚凯亚超星系团', 'Laniakea Supercluster', 'Supercúmulo Laniakea'], size: ['直径约 5.2 亿光年', 'about 520 million light years across', 'unos 520 millones de años luz'],
    text: ['名字在夏威夷语里是“无尽的天堂”。2014 年，塔利等人按星系的运动方向划出它的边界：里面约 10 万个星系都流向巨引源一带。橙色细线示意这种流动，蓝色细线流向邻近的其他超星系团。', 'Hawaiian for “immeasurable heaven”. In 2014 R. Brent Tully and colleagues drew its border from the motions of galaxies: about 100,000 of them stream towards the Great Attractor. Orange lines illustrate that flow, blue ones lead to neighbouring superclusters.', '«Cielo inmenso» en hawaiano. En 2014 R. Brent Tully y su equipo trazaron su límite según el movimiento de las galaxias: unas 100 000 fluyen hacia el Gran Atractor. Las líneas naranjas ilustran ese flujo; las azules van a supercúmulos vecinos.'] },
  { id: 'web', d: 4.6e9, name: ['宇宙网', 'The cosmic web', 'La red cósmica'], size: ['画面跨度约 35 亿光年', 'about 3.5 billion light years in view', 'unos 3500 millones de años luz en pantalla'],
    text: ['在更大的尺度上，星系排成丝和墙，中间是巨大的空洞，像一张网。有名字的结构位置真实；其余的点由计算机按宇宙结构形成的规律生成，不是真实星系的位置。', 'On larger scales galaxies line up in filaments and walls around huge voids. Named structures are at their real positions; the other points are generated by a computer from the way cosmic structure grows and are not real galaxies.', 'A mayor escala las galaxias forman filamentos y muros en torno a enormes vacíos. Las estructuras con nombre están en su posición real; el resto de puntos los genera el ordenador según cómo crece la estructura cósmica.'] },
  { id: 'universe', d: 1.32e11, name: ['可观测宇宙', 'Observable universe', 'Universo observable'], size: ['半径约 465 亿光年', 'about 46.5 billion light years in radius', 'unos 46 500 millones de años luz de radio'],
    text: ['我们能看到的全部。宇宙年龄约 138 亿年，但空间一直在膨胀，所以边界现在离我们约 465 亿光年。看得越远，看到的越早：圆环标出光出发的年代，最外层是大爆炸后 38 万年留下的宇宙微波背景。边界之外还有什么，目前无法观测。点的分布是示意。', 'Everything we can see. The universe is about 13.8 billion years old, but space has kept expanding, so the edge is now some 46.5 billion light years away. Farther means earlier: rings mark when the light set out, and the outer shell is the cosmic microwave background, 380,000 years after the Big Bang. What lies beyond cannot be observed. The points are illustrative.', 'Todo lo que podemos ver. El universo tiene unos 13 800 millones de años, pero el espacio no ha dejado de expandirse: el borde está hoy a unos 46 500 millones de años luz. Más lejos es más antiguo: los anillos marcan cuándo partió la luz y la capa exterior es el fondo cósmico de microondas. Lo que hay más allá no se puede observar. Los puntos son ilustrativos.'] },
];

// ---------------------------------------------------------------- shaders
const PT_VS = `attribute float size; attribute vec3 color; attribute float alpha; uniform float pr; uniform float fade; varying vec3 vC; varying float vA;
  void main(){ vC=color; vA=alpha*fade; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*pr; gl_Position=projectionMatrix*mv; }`;
const PT_FS = `varying vec3 vC; varying float vA; void main(){ float d=length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard; float c=exp(-d*d*3.5); gl_FragColor=vec4(vC*c*vA,1.0); }`;
// a small picture of a galaxy: tilted disk with two arms, a smooth ball, or a patchy cloud; never smaller than uMin pixels
const GX_VS = `attribute float size; attribute vec3 color; attribute vec4 look; uniform float pr; uniform float fade; uniform float uPx; uniform float uMin; varying vec3 vC; varying vec4 vL; varying float vA;
  void main(){ vC=color; vL=look; vec4 mv=modelViewMatrix*vec4(position,1.0); float px=size/max(1.0,-mv.z)*uPx; float s=max(px*1.25,uMin*(look.x<0.5?1.6:look.x<1.5?0.8:0.95)); vA=fade; gl_PointSize=min(s,260.0)*pr; gl_Position=projectionMatrix*mv; }`;
const GX_FS = `varying vec3 vC; varying vec4 vL; varying float vA;
  float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
  void main(){ vec2 q=(gl_PointCoord-0.5)*2.0; q.y=-q.y; float c=cos(vL.z), s=sin(vL.z); q=vec2(q.x*c+q.y*s,-q.x*s+q.y*c); q.y/=max(0.16,cos(vL.y)); float r=length(q); if(r>1.0) discard;
    float edge=1.0-smoothstep(0.7,1.0,r), b; vec3 col=vC;
    if(vL.x<0.5){ float a=atan(q.y,q.x), arm=0.5+0.5*cos(2.0*(a-3.2*log(r+0.12))+vL.w); b=0.95*exp(-r*r*26.0)+exp(-r*2.7)*(0.3+0.95*arm*arm*smoothstep(0.06,0.2,r)); col=mix(vC,vec3(1.0,0.85,0.62),exp(-r*r*14.0)); }
    else if(vL.x<1.5){ b=1.1*exp(-r*r*7.0); }
    else { b=exp(-r*r*4.0)*(0.55+0.7*h(floor(q*5.0+vL.w*7.0))); }
    gl_FragColor=vec4(min(col*b*edge*vA*1.45,vec3(1.0)),1.0); }`;
const SHELL_VS = `varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP=normalize(position); vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`;

function points(P, C, S, A, fade, pr) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(S, 1)); g.setAttribute('alpha', new THREE.Float32BufferAttribute(A, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: PT_VS, fragmentShader: PT_FS, uniforms: { pr, fade }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
  m.frustumCulled = false; return m;
}
const gaussOf = (r) => () => (r() + r() + r() + r() - 2) * 1.732;

/**
 * Points gathered into walls, filaments and knots by the Zel'dovich approximation: a jittered grid moved by a random sum
 * of waves. Box from −1 to 1, waves between two lengths, clipped to the unit ball.
 */
function web(side, modes, seed, l0, l1, amp) {
  const r = rng(seed), K = [];
  for (let k = 0; k < modes; k++) {
    const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u), L = l0 * Math.pow(l1 / l0, r()), f = Math.PI * 2 / L;
    K.push([s * Math.cos(a), s * Math.sin(a), u, f, r() * Math.PI * 2, amp * L / Math.sqrt(modes) * (0.6 + 0.8 * r())]);
  }
  const out = [];
  for (let i = 0; i < side; i++) for (let j = 0; j < side; j++) for (let k = 0; k < side; k++) {
    const q = [(i + r()) / side * 2 - 1, (j + r()) / side * 2 - 1, (k + r()) / side * 2 - 1];
    if (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] > 1.08) continue;
    let x = q[0], y = q[1], z = q[2];
    for (const m of K) { const d = m[5] * Math.sin((m[0] * q[0] + m[1] * q[1] + m[2] * q[2]) * m[3] + m[4]); x += m[0] * d; y += m[1] * d; z += m[2] * d; }
    out.push([x, y, z]);
  }
  return out;
}

// supergalactic axes in equatorial coordinates (north pole at l = 47.37°, b = 6.32°)
const galDir = (l, b) => galToEq([Math.cos(b * RAD) * Math.cos(l * RAD), Math.cos(b * RAD) * Math.sin(l * RAD), Math.sin(b * RAD)]);
const SGZ = world(galDir(47.37, 6.32)).normalize(), SGX = world(galDir(137.37, 0)).normalize(), SGY = new THREE.Vector3().crossVectors(SGZ, SGX);
const NGP = world(galDir(0, 90)).normalize();
export const GC = world(galToEq([R0_LY, 0, 0]));

export function createCosmos(scene, pr, tex) {
  const root = new THREE.Group(); scene.add(root);
  const F = { lg: { value: 0 }, near: { value: 0 }, flow: { value: 0 }, web: { value: 0 }, all: { value: 0 } };
  const px = { value: 500 };
  const items = [];            // named things: { id, name, text, w, d, kind, lo, hi, pri }
  const add = (o) => { items.push(o); return o; };

  // ---- galaxies
  const glx = (rows, fade, min) => {
    const P = [], C = [], S = [], L = [], r = rng(77);
    for (const g of rows) {
      const w = world(raDecToEq(g[1], g[2], g[3])); P.push(w.x, w.y, w.z); S.push(g[5]);
      C.push(...{ s: [0.72, 0.82, 1], e: [1, 0.86, 0.66], i: [0.75, 0.85, 1] }[g[4]]);
      L.push({ s: 0, e: 1, i: 2 }[g[4]], (g[8] || 35) * RAD, (90 - (g[9] || r() * 180)) * RAD, r() * 6.28);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    geo.setAttribute('size', new THREE.Float32BufferAttribute(S, 1)); geo.setAttribute('look', new THREE.Float32BufferAttribute(L, 4));
    const m = new THREE.Points(geo, new THREE.ShaderMaterial({ vertexShader: GX_VS, fragmentShader: GX_FS, uniforms: { pr, fade, uPx: px, uMin: { value: min } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    m.frustumCulled = false; root.add(m); return m;
  };
  const inside = G.filter((g) => g[7] !== 'n'), outside = G.filter((g) => g[7] === 'n');
  const mLg = glx(inside, F.lg, 13), mOut = glx(outside, F.near, 18);
  for (const g of G) add({ id: g[0], name: g[6], w: world(raDecToEq(g[1], g[2], g[3])), d: g[3], kind: 'galaxy', gtype: g[4], group: g[7], size: g[5],
    lo: g[7] === 'm' ? 2.5e5 : g[7] === 'n' && g[3] > 8e6 ? 8e6 : 6e5, hi: g[7] === 'm' ? 3e6 : g[7] === 'n' && g[3] > 8e6 ? 9e7 : 1.6e7, pri: g[5] > 9000 ? 2 : 3 });
  // Andromeda, Triangulum and the Milky Way itself, once their points or pictures have shrunk to a few pixels
  const mwPic = glx([['mw', 0, 0, 1, 's', 1e5, null, '', 40, 40]], { value: 1 }, 26);
  { const p = mwPic.geometry.attributes.position; p.setXYZ(0, GC.x, GC.y, GC.z); }
  const big = glx([['m31', 10.685, 41.269, 2.54e6, 's', 1.5e5, null, '', 77, 35], ['m33', 23.46, 30.66, 2.73e6, 's', 6e4, null, '', 54, 23]], { value: 1 }, 24);

  // ---- clusters and the threads between them
  const node = new Map(N.map((n) => [n[0], { w: world(raDecToEq(n[1], n[2], n[3] * MLY)), n: n[4], r: n[5] * MLY }]));
  let mNodes = null, flow = null, outline = null, mWeb = null, mAll = null, shell = null, rings = null, far = null;
  function buildNear() {
    const r = rng(20140904), ga = gaussOf(r), P = [], C = [], S = [], A = [];
    const put = (v, s, a, warm) => { P.push(v.x, v.y, v.z); C.push(...(warm ? [1, 0.84 + r() * 0.1, 0.62 + r() * 0.12] : [0.7 + r() * 0.2, 0.82, 1])); S.push(s); A.push(a); };
    const v = new THREE.Vector3();
    for (const n of node.values()) for (let k = 0; k < n.n * 1.6; k++) {
      const f = Math.pow(r(), 1.3) * 1.5 + 0.12;                                       // dense core, loose edge; ellipticals gather in the core
      put(v.set(ga(), ga(), ga()).multiplyScalar(n.r * f * 0.8).add(n.w), 1.7 + r() * 1.5, 0.35 + 0.4 * r(), f < 0.7);
    }
    for (const [a, b, n] of LINKS) {
      const A0 = node.get(a), B0 = node.get(b), L = A0.w.distanceTo(B0.w), bow = new THREE.Vector3(ga(), ga(), ga()).multiplyScalar(L * 0.11), b2 = new THREE.Vector3(ga(), ga(), ga()).multiplyScalar(L * 0.05);
      for (let k = 0; k < n * 3; k++) {
        const t = r(), s = Math.sin(t * Math.PI), wd = Math.min(L * 0.055, 14 * MLY) * (0.45 + 0.7 * Math.abs(Math.sin(t * 9 + n)));
        put(v.lerpVectors(A0.w, B0.w, t).addScaledVector(bow, s).addScaledVector(b2, Math.sin(t * 6.283)).add(new THREE.Vector3(ga(), ga(), ga()).multiplyScalar(wd)), 1.4 + r(), 0.2 + 0.3 * r(), r() < 0.3);
      }
    }
    mNodes = points(P, C, S, A, F.near, pr); root.add(mNodes);
  }

  // ---- flows: every place follows the pull of the big concentrations, small basins empty into larger ones
  const PULL = [['norma', 10, 0], ['centaurus', 4, 0], ['pavo', 2.4, 0], ['hydra', 2.2, 0], ['virgo', 1.8, 0], ['antlia', 0.8, 0], ['fornax', 0.6, 0], ['perseus', 7, 1], ['pisces', 4, 1], ['coma', 8, 1], ['leo_cl', 3, 1], ['hercules', 7, 1], ['shapley', 22, 1], ['ophiuchus', 2.6, 1]];
  const NEXT = { centaurus: 'norma', pavo: 'norma', hydra: 'centaurus', virgo: 'centaurus', antlia: 'hydra', fornax: 'virgo', pisces: 'perseus', leo_cl: 'coma' };
  function stream(start) {
    const x = start.clone(), path = [x.clone()], v = new THREE.Vector3(), d = new THREE.Vector3();
    let end = null;
    for (let k = 0; k < 150 && !end; k++) {
      v.set(0, 0, 0);
      for (const p of PULL) { d.copy(node.get(p[0]).w).sub(x); const q = d.length() / MLY; if (q < 9) { end = p; break; } v.addScaledVector(d, p[1] / (q * (q * q + 400))); }
      if (!end) { x.addScaledVector(v.normalize(), 5 * MLY); path.push(x.clone()); }
    }
    if (!end) return null;
    let at = end[0]; const trunk = path.length;
    while (NEXT[at]) {                                                                  // on along the trunk to the main basin
      const a = node.get(at).w, b = node.get(NEXT[at]).w, n = Math.ceil(a.distanceTo(b) / (6 * MLY)), side = new THREE.Vector3().crossVectors(a, b).normalize().multiplyScalar(a.distanceTo(b) * 0.06);
      for (let k = 1; k <= n; k++) path.push(new THREE.Vector3().lerpVectors(a, b, k / n).addScaledVector(side, Math.sin(k / n * Math.PI)));
      at = NEXT[at];
    }
    return { path, ours: !end[2], trunk };
  }
  const centre = new THREE.Vector3();
  function buildFlow() {
    centre.copy(node.get('norma').w).multiplyScalar(0.72);
    const r = rng(5021), ga = gaussOf(r), P = [], C = [];
    let ours = 0, theirs = 0;
    for (let k = 0; k < 2600 && (ours < 330 || theirs < 260); k++) {
      const s = new THREE.Vector3(ga(), ga(), ga() * 0.8).multiplyScalar(170 * MLY).add(centre), f = stream(s);
      if (!f || (f.ours ? s.distanceTo(centre) > 262 * MLY || ours++ >= 330 : theirs++ >= 260)) continue;
      const j = new THREE.Vector3(ga(), ga(), ga()).multiplyScalar(2.2 * MLY), c = f.ours ? [1, 0.55, 0.2] : [0.25, 0.45, 0.8];
      for (let i = 0; i + 1 < f.path.length; i++) {
        const a = f.path[i], b = f.path[i + 1]; P.push(a.x + j.x, a.y + j.y, a.z + j.z, b.x + j.x, b.y + j.y, b.z + j.z);
        for (const q of [i, i + 1]) { const g = (0.1 + 0.62 * Math.min(1, q / f.trunk)) * (f.ours ? 1 : 0.6) * (q > f.trunk ? 0.14 : 1); /* many streams share the trunk: each one fainter there */ C.push(c[0] * g, c[1] * g, c[2] * g); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    flow = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    flow.frustumCulled = false; root.add(flow);
    // the watershed in the supergalactic plane: walk outwards until the flow leads somewhere else
    const n = 90, R = [];
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, u = SGX.clone().multiplyScalar(Math.cos(a)).addScaledVector(SGY, Math.sin(a)); let q = 120;
      for (; q < 285; q += 9) { const f = stream(centre.clone().addScaledVector(u, q * MLY)); if (!f || !f.ours) break; }
      R.push(q);
    }
    const sm = R.map((_, k) => { let s = 0; for (let j = -3; j <= 3; j++) s += R[(k + j + n) % n]; return s / 7; });
    const pts = sm.map((q, k) => { const a = k / n * Math.PI * 2; return centre.clone().addScaledVector(SGX, Math.cos(a) * q * MLY).addScaledVector(SGY, Math.sin(a) * q * MLY); });
    const curve = new THREE.CatmullRomCurve3(pts, true).getPoints(360);
    outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(curve), new THREE.LineBasicMaterial({ color: 0xffa050, transparent: true, depthWrite: false, depthTest: false }));
    outline.frustumCulled = false; root.add(outline);
    // someone lost in the numbers wants the name at the rim, not in the middle of the knot
    add({ id: 'laniakea', name: STAGES[4].name, text: STAGES[4].text, w: pts[Math.round(n * 0.62)], d: 0, kind: 'super', lo: 3.5e8, hi: 4e9, pri: 0 });
  }

  // ---- the web out to 1.9 billion light years
  function buildWeb() {
    const R = 1.95e9, r = rng(31), P = [], C = [], S = [], A = [], v = new THREE.Vector3();
    const holes = VOIDS.map((o) => ({ w: world(raDecToEq(o[1], o[2], o[3] * MLY)), r: o[4] * MLY }));
    for (const q of web(54, 70, 99, 0.17, 0.55, 0.36)) {
      v.set(q[0], q[1], q[2]); const u = v.length(); if (u > 1) continue; v.multiplyScalar(R);
      for (const h of holes) { const d = v.distanceTo(h.w); if (d < h.r) v.sub(h.w).multiplyScalar((h.r * (0.96 + 0.12 * r())) / Math.max(d, 1)).add(h.w); }
      const l = v.length() / MLY, dim = Math.max(0.12, Math.min(1, (l - 150) / 350)) * (1 - 0.75 * Math.max(0, (u - 0.7) / 0.3)) * Math.max(0.1, Math.exp(-((v.dot(SGZ) / R / 0.24) ** 2)));   // brightest in a slice through our own place, or the threads would hide one another; inside, the named clusters take over
      P.push(v.x, v.y, v.z); const w = r(); C.push(0.72 + 0.28 * w, 0.76 + 0.08 * w, 1 - 0.32 * w); S.push(1.6 + r() * 1.0); A.push((0.45 + 0.45 * r()) * dim);
    }
    mWeb = points(P, C, S, A, F.web, pr); root.add(mWeb);
  }

  // ---- everything we can see
  const RING = [1, 5, 10, 13].map((t) => ({ t, R: cosmology(zOfLookback(t)).d }));
  const uShell = { fade: F.all, time: { value: 0 } };
  function buildAll() {
    const r = rng(1380), P = [], C = [], S = [], A = [], edge = CMB.d;
    // colour by the age of the light: today's golden galaxies, the blue rush of star birth ten billion years ago, the first red sparks
    const ramp = [[0, [1, 0.88, 0.7]], [0.12, [1, 0.86, 0.7]], [0.36, [0.62, 0.76, 1]], [0.62, [0.5, 0.62, 1]], [0.72, [1, 0.5, 0.36]], [1, [0.8, 0.22, 0.12]]];
    for (const q of web(52, 70, 4242, 0.13, 0.36, 0.34)) {
      const u = Math.hypot(q[0], q[1], q[2]); if (u > 0.74 && r() > Math.max(0, 1 - (u - 0.74) / 0.06)) continue;    // no galaxies before the first stars
      let k = 1; while (k < ramp.length - 1 && u > ramp[k][0]) k++;
      const f = Math.min(1, (u - ramp[k - 1][0]) / (ramp[k][0] - ramp[k - 1][0])), a = ramp[k - 1][1], b = ramp[k][1];
      P.push(q[0] * edge, q[1] * edge, q[2] * edge); C.push(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f); S.push(1.6 + r() * 0.8); A.push((0.42 + 0.4 * r()) * Math.max(0.1, Math.exp(-(((q[0] * SGZ.x + q[1] * SGZ.y + q[2] * SGZ.z) / 0.2) ** 2))));
    }
    mAll = points(P, C, S, A, F.all, pr); root.add(mAll);
    // the microwave background: random hot and cold patches with the right look, not the real map
    shell = new THREE.Mesh(new THREE.SphereGeometry(edge, 96, 64), new THREE.ShaderMaterial({ vertexShader: SHELL_VS, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, uniforms: uShell,
      fragmentShader: `${tex}
      uniform float fade; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main(){ float n=0.55*snoise(vP*9.0)+0.5*snoise(vP*21.0+4.0)+0.38*snoise(vP*46.0+9.0)+0.2*snoise(vP*95.0); n=clamp(n*0.55+0.5,0.0,1.0);
        vec3 c=n<0.5?mix(vec3(0.03,0.09,0.42),vec3(0.3,0.68,0.8),n*2.0):mix(vec3(0.95,0.78,0.3),vec3(0.72,0.13,0.05),n*2.0-1.0); float rim=1.0-abs(dot(normalize(vN),normalize(vV)));
        float a=gl_FrontFacing?0.04+0.6*pow(rim,5.0):0.13+0.5*pow(rim,3.0); gl_FragColor=vec4(c,a*fade); }` }));
    shell.renderOrder = -1; root.add(shell);
    rings = new THREE.Group();
    for (const q of RING) {
      const pts = []; for (let k = 0; k <= 160; k++) { const a = k / 160 * Math.PI * 2; pts.push(new THREE.Vector3().addScaledVector(SGX, Math.cos(a) * q.R).addScaledVector(SGY, Math.sin(a) * q.R)); }
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x86a8d8, transparent: true, depthWrite: false, depthTest: false })); l.frustumCulled = false; rings.add(l);
      add({ id: 'ring' + q.t, name: { 1: ['10 亿年前的光', 'Light from 1 billion years ago', 'Luz de hace 1000 millones de años'], 5: ['50 亿年前的光', '5 billion years ago', 'Hace 5000 millones de años'], 10: ['100 亿年前的光', '10 billion years ago', 'Hace 10 000 millones de años'], 13: ['130 亿年前的光', '13 billion years ago', 'Hace 13 000 millones de años'] }[q.t],
        w: new THREE.Vector3().addScaledVector(SGX, 0.5 * q.R).addScaledVector(SGY, -0.866 * q.R), d: q.R, kind: 'ring', lo: q.t < 5 ? 1.4e10 : 3e10, hi: q.t < 5 ? 6e10 : 1e12, pri: 1 });
    }
    root.add(rings);
    add({ id: 'cmb', name: ['宇宙微波背景', 'Cosmic microwave background', 'Fondo cósmico de microondas'], text: ['大爆炸后约 38 万年，宇宙冷却到变得透明，那时发出的光就是今天能看到的最古老的光。', 'About 380,000 years after the Big Bang the universe cooled enough to become transparent. This is the oldest light we can see.', 'Unos 380 000 años después del Big Bang el universo se volvió transparente. Es la luz más antigua que podemos ver.'], w: SGY.clone().multiplyScalar(edge), d: edge, z: 1090, look: CMB.t, kind: 'cmb', lo: 5e10, hi: 1e12, pri: 0 });
    const P2 = [], C2 = [], S2 = [], A2 = [];
    for (const it of items) if (it.z && it.kind !== 'cmb') { P2.push(it.w.x, it.w.y, it.w.z); C2.push(1, 0.92, 0.6); S2.push(7); A2.push(1); }
    far = points(P2, C2, S2, A2, F.web, pr); root.add(far);
  }
  for (const n of N) if (n[6]) add({ id: n[0], name: n[6], text: n[7], w: node.get(n[0]).w, d: n[3] * MLY, kind: 'cluster', lo: n[3] < 70 ? 2.5e7 : n[3] < 260 ? 1.2e8 : 4e8, hi: n[0] === 'shapley' || n[0] === 'norma' ? 9e9 : n[3] < 70 ? 1.6e9 : n[3] < 260 ? 2.6e9 : 9e9, pri: n[0] === 'norma' || n[0] === 'virgo' ? 1 : n[4] > 400 ? 2 : 3 });
  for (const o of VOIDS) add({ id: o[0], name: o[5], text: o[6], w: world(raDecToEq(o[1], o[2], o[3] * MLY)), d: o[3] * MLY, kind: 'void', lo: o[3] < 100 ? 8e7 : 1e9, hi: o[3] < 100 ? 9e8 : 8e9, pri: 2 });
  for (const o of FAR) { const c = cosmology(o[3]); add({ id: o[0], name: o[4], text: o[5], w: world(raDecToEq(o[1], o[2], c.d)), d: c.d, z: o[3], look: c.t, kind: o[0].includes('wall') ? 'wall' : o[0] === 'saraswati' ? 'super' : o[0] === 'gsz14' ? 'galaxy' : 'quasar', gtype: 'i', lo: c.d * 1.2, hi: c.d < 3e9 ? 3e10 : 1e12, pri: 2 }); }
  add({ id: 'home_mw', name: ['银河系（我们在这里）', 'Milky Way (we are here)', 'Vía Láctea (estamos aquí)'], w: GC, d: 0, kind: 'home', lo: 5e5, hi: 2.4e7, pri: 0 });
  add({ id: 'home_lg', name: ['本星系群（我们在这里）', 'Local Group (we are here)', 'Grupo Local (estamos aquí)'], w: new THREE.Vector3(), d: 0, kind: 'home', lo: 2.4e7, hi: 8e9, pri: 0 });
  add({ id: 'home_all', name: ['我们在这里', 'We are here', 'Estamos aquí'], w: new THREE.Vector3(), d: 0, kind: 'home', lo: 8e9, hi: 1e12, pri: 0 });

  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  return {
    items, F, SGZ, NGP,
    /** d: camera distance from what it looks at; pxPerRad: screen pixels per radian. */
    update(d, pxPerRad) {
      px.value = pxPerRad;
      // built when first needed: a visitor who stays among the stars never pays for them
      if (d > 8e6 && !mNodes) buildNear(); else if (d > 6e7 && !flow) buildFlow(); else if (d > 2e8 && !mWeb) buildWeb(); else if (d > 1.5e9 && !mAll) buildAll();
      F.lg.value = sm(2.5e5, 9e5, d) * (1 - sm(3e7, 9e7, d)); mLg.visible = F.lg.value > 0.01;
      F.near.value = sm(4e6, 1.6e7, d) * (1 - sm(6e9, 1.6e10, d)) * (1 - 0.72 * sm(9e8, 3.5e9, d)); mOut.visible = d > 2e6 && d < 4e8;
      mwPic.visible = d > 2.2e6 && d < 1.2e8; big.visible = d > 2.2e6 && d < 1.2e8;
      if (mNodes) mNodes.visible = F.near.value > 0.01;
      F.flow.value = sm(1.6e8, 5e8, d) * (1 - sm(2.4e9, 5e9, d));
      if (flow) { flow.visible = outline.visible = F.flow.value > 0.01; flow.material.opacity = F.flow.value * 0.75; outline.material.opacity = F.flow.value * 0.8; }
      F.web.value = sm(3e8, 1.6e9, d) * (1 - sm(1.4e10, 3.6e10, d)); if (mWeb) mWeb.visible = F.web.value > 0.01;
      F.all.value = sm(9e9, 4e10, d); if (mAll) { mAll.visible = shell.visible = rings.visible = F.all.value > 0.01; for (const l of rings.children) l.material.opacity = F.all.value * 0.42; far.visible = d > 2e9; }
    },
  };
}
