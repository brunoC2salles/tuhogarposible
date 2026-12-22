import type { Lead } from '@/types/crm';

// Zonas de campaña (22/12/2026): Madrid, Barcelona, Valencia, Sevilla y Málaga van como ciudad
// (con los municipios a unos 25 km); el resto se suma por comunidad autónoma.
// Lo que no se puede asociar con seguridad devuelve null y se corrige a mano.

const lista = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);

const AREAS: Record<string, string[]> = {
  Madrid: lista('getafe, leganes, alcorcon, mostoles, fuenlabrada, parla, pinto, coslada, san fernando de henares, torrejon de ardoz, alcobendas, san sebastian de los reyes, pozuelo de alarcon, majadahonda, las rozas, boadilla del monte, rivas, villaviciosa de odon, mejorada del campo, vallecas, carabanchel, usera, villaverde, vicalvaro, hortaleza'),
  Barcelona: lista('hospitalet, badalona, santa coloma de gramenet, cornella, esplugues, sant boi, el prat, viladecans, gava, castelldefels, sant cugat, cerdanyola, montcada, sant adria, sant joan despi, sant feliu de llobregat, rubi, ripollet, barbera del valles, sabadell, terrassa, mollet, el masnou, montgat, premia'),
  Valencia: lista('torrent, paterna, mislata, burjassot, alboraya, manises, quart de poblet, aldaia, alaquas, xirivella, catarroja, paiporta, la pobla de vallbona, moncada, godella, massamagrell'),
  Sevilla: lista('dos hermanas, alcala de guadaira, mairena del aljarafe, la rinconada, san juan de aznalfarache, camas, tomares, coria del rio, guillena, bormujos, castilleja'),
  Málaga: lista('torremolinos, rincon de la victoria, alhaurin de la torre, benalmadena, cartama'),
};

// Municipios fuera de las áreas anteriores
const MUNICIPIOS: Record<string, string[]> = {
  'Andalucía': lista('almonte, andujar, la carolina, fuente vaqueros, lora del rio, jerez, sanlucar de barrameda, rota, puerto de santa maria, chiclana, marbella, fuengirola, mijas, sayalonga, algeciras, estepona, velez malaga, motril, linares, utrera, ecija'),
  'Aragón': [],
  'Asturias': lista('gijon, aviles'),
  'Islas Baleares': lista('llubi, porto cristo, ciutadella, manacor, inca'),
  'Canarias': lista('la laguna, arrecife, arona, adeje, telde'),
  'Cantabria': lista('torrelavega'),
  'Castilla-La Mancha': lista('calzada de calatrava, miguelturra, sesena, puertollano, talavera de la reina'),
  'Castilla y León': lista('iscar, ponferrada, miranda de ebro, aranda de duero'),
  'Cataluña': lista('reus, vidreres, suria, torello, figueres, manresa, vic, mataro, granollers, vilanova i la geltru, tortosa'),
  'Comunitat Valenciana': lista('alcoy, calpe, el verger, elche, xativa, torrevieja, orihuela, benidorm, denia, gandia, sagunto, ontinyent'),
  'Extremadura': lista('merida, plasencia'),
  'Galicia': lista('cambados, compostela, vigo, ferrol'),
  'Comunidad de Madrid': lista('alcala de henares, aranjuez, arganda, collado villalba, valdemoro'),
  'Región de Murcia': lista('lorca, aguilas, cartagena, molina de segura'),
  'Navarra': lista('tudela'),
  'País Vasco': lista('erandio, barakaldo, getxo, irun'),
  'La Rioja': lista('calahorra'),
  'Ceuta': [],
  'Melilla': [],
};

// Provincias, capitales y nombres de la comunidad
const PROVINCIAS: Record<string, string[]> = {
  'Andalucía': lista('andalucia, almeria, cadiz, cordoba, granada, huelva, jaen'),
  'Aragón': lista('aragon, huesca, teruel, zaragoza'),
  'Asturias': lista('asturias, oviedo'),
  'Islas Baleares': lista('baleares, balears, mallorca, menorca, ibiza'),
  'Canarias': lista('canarias, tenerife, gran canaria, las palmas, lanzarote, fuerteventura'),
  'Cantabria': lista('cantabria, santander'),
  'Castilla-La Mancha': lista('castilla la mancha, albacete, ciudad real, cuenca, guadalajara, toledo'),
  'Castilla y León': lista('castilla y leon, avila, burgos, leon, palencia, salamanca, segovia, soria, valladolid, zamora'),
  'Cataluña': lista('cataluna, catalunya, gerona, girona, lerida, lleida, tarragona, ampurda, emporda'),
  'Comunitat Valenciana': lista('comunidad valenciana, comunitat valenciana, alicante, alacant, castellon'),
  'Extremadura': lista('extremadura, badajoz, caceres'),
  'Galicia': lista('galicia, coruna, lugo, ourense, orense, pontevedra'),
  'Comunidad de Madrid': lista('comunidad de madrid'),
  'Región de Murcia': lista('murcia'),
  'Navarra': lista('navarra, pamplona'),
  'País Vasco': lista('pais vasco, euskadi, bizkaia, vizcaya, bilbao, gipuzkoa, guipuzcoa, san sebastian, donostia, alava, araba, vitoria'),
  'La Rioja': lista('la rioja, logrono'),
  'Ceuta': lista('ceuta'),
  'Melilla': lista('melilla'),
};

const CIUDADES: Record<string, string> = {
  Madrid: 'Comunidad de Madrid',
  Barcelona: 'Cataluña',
  Valencia: 'Comunitat Valenciana',
  Sevilla: 'Andalucía',
  Málaga: 'Andalucía',
};
const CON_RESTO = new Set(Object.values(CIUDADES));
const etiqueta = (comunidad: string) => (CON_RESTO.has(comunidad) ? `${comunidad} (resto)` : comunidad);

export const esCiudadGrande = (zona: string) => zona in CIUDADES;
export const nombreBusqueda = (zona: string) => zona.replace(' (resto)', '');

const normalizar = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

type Entrada = [nombre: string, zona: string];
const ESPECIFICOS: Entrada[] = [
  ...Object.entries(AREAS).flatMap(([zona, ns]) => ns.map(n => [n, zona] as Entrada)),
  ...Object.entries(MUNICIPIOS).flatMap(([c, ns]) => ns.map(n => [n, etiqueta(c)] as Entrada)),
];
const GENERALES: Entrada[] = [
  ...Object.keys(CIUDADES).map(c => [normalizar(c), c] as Entrada),
  ...Object.entries(PROVINCIAS).flatMap(([c, ns]) => ns.map(n => [n, etiqueta(c)] as Entrada)),
];

const buscar = (texto: string, entradas: Entrada[]) => {
  const halladas = entradas.filter(([n]) => ` ${texto} `.includes(` ${n} `));
  // Un nombre contenido en otro más largo no cuenta ("madrid" dentro de "comunidad de madrid")
  return halladas.filter(([n]) => !halladas.some(([m]) => m !== n && ` ${m} `.includes(` ${n} `)));
};

export const zonaDeTexto = (crudo: string): string | null => {
  const texto = normalizar(crudo);
  // "Madrid o Valencia": no se adivina
  if (/ o (?!alrededores)/.test(texto)) return null;
  const especificas = buscar(texto, ESPECIFICOS);
  const halladas = especificas.length ? especificas : buscar(texto, GENERALES);
  const zonas = [...new Set(halladas.map(([, z]) => z))];
  if (zonas.length !== 1) return null;
  const zona = zonas[0];
  return !especificas.length && /\bprovincia\b/.test(texto) && zona in CIUDADES ? etiqueta(CIUDADES[zona]) : zona;
};

export const textoDeLead = (lead: Lead) => (lead.ciudad_interes || lead.zona_interes || '').trim();
export const zonaDeLead = (lead: Lead) => zonaDeTexto(textoDeLead(lead));
