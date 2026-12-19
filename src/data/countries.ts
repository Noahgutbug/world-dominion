// Länderdaten (gerundete, ungefähre Werte um 2024; Bevölkerung in Mio., BIP in Mrd. US-$,
// Militär = aktive Streitkräfte in Tausend). Grundlage für den „realistischen Start“.
// Format: ISO-Numerisch|Name|Bev|BIP|HauptstadtBreite|HauptstadtLänge|Hauptstadt|Kontinent|Militär

const RAW = `004|Afghanistan|41|17|34.5|69.2|Kabul|AS|150
008|Albanien|2.8|23|41.3|19.8|Tirana|EU|7
012|Algerien|45|240|36.75|3.05|Algier|AF|140
024|Angola|36|90|-8.8|13.2|Luanda|AF|107
031|Aserbaidschan|10|72|40.4|49.9|Baku|AS|65
032|Argentinien|46|630|-34.6|-58.4|Buenos Aires|SA|75
036|Australien|26|1700|-35.3|149.1|Canberra|OC|60
040|Österreich|9|520|48.2|16.4|Wien|EU|23
044|Bahamas|0.4|14|25.05|-77.35|Nassau|NA|2
048|Bahrain|1.5|45|26.2|50.6|Manama|AS|18
050|Bangladesch|172|450|23.8|90.4|Dhaka|AS|160
051|Armenien|2.8|24|40.2|44.5|Jerewan|AS|42
052|Barbados|0.3|6|13.1|-59.6|Bridgetown|NA|1
056|Belgien|11.7|630|50.85|4.35|Brüssel|EU|24
064|Bhutan|0.8|3|27.5|89.6|Thimphu|AS|8
068|Bolivien|12|46|-16.5|-68.15|La Paz|SA|34
070|Bosnien und Herzegowina|3.2|27|43.85|18.4|Sarajevo|EU|10
072|Botswana|2.6|20|-24.65|25.9|Gaborone|AF|9
076|Brasilien|216|2200|-15.8|-47.9|Brasília|SA|360
084|Belize|0.4|3|17.25|-88.77|Belmopan|NA|2
090|Salomonen|0.7|2|-9.43|159.95|Honiara|OC|1
096|Brunei|0.45|15|4.9|114.95|Bandar Seri Begawan|AS|7
100|Bulgarien|6.5|100|42.7|23.3|Sofia|EU|37
104|Myanmar|54|65|19.75|96.1|Naypyidaw|AS|400
108|Burundi|13|3|-3.4|29.35|Gitega|AF|30
112|Belarus|9.2|72|53.9|27.55|Minsk|EU|48
116|Kambodscha|17|31|11.55|104.9|Phnom Penh|AS|124
120|Kamerun|28|48|3.85|11.5|Yaoundé|AF|25
124|Kanada|40|2100|45.4|-75.7|Ottawa|NA|68
132|Kap Verde|0.6|2.5|14.92|-23.5|Praia|AF|1
140|Zentralafrikanische Republik|5.5|2.7|4.4|18.55|Bangui|AF|9
144|Sri Lanka|22|84|6.9|79.85|Colombo|AS|255
148|Tschad|18|13|12.1|15.05|N’Djamena|AF|33
152|Chile|19.5|335|-33.45|-70.65|Santiago|SA|77
156|China|1410|18000|39.9|116.4|Peking|AS|2035
158|Taiwan|23.5|760|25.05|121.55|Taipeh|AS|170
170|Kolumbien|52|360|4.6|-74.1|Bogotá|SA|290
174|Komoren|0.85|1.3|-11.7|43.25|Moroni|AF|1
178|Kongo|6|15|-4.27|15.28|Brazzaville|AF|10
180|DR Kongo|102|66|-4.32|15.31|Kinshasa|AF|135
188|Costa Rica|5.2|85|9.93|-84.08|San José|NA|1
191|Kroatien|3.9|80|45.8|15.98|Zagreb|EU|15
192|Kuba|11|110|23.13|-82.38|Havanna|NA|50
196|Zypern|1.3|32|35.17|33.36|Nikosia|EU|12
203|Tschechien|10.9|330|50.08|14.43|Prag|EU|27
204|Benin|13.7|20|6.5|2.6|Porto-Novo|AF|12
208|Dänemark|5.9|400|55.68|12.57|Kopenhagen|EU|15
212|Dominica|0.07|0.6|15.3|-61.39|Roseau|NA|1
214|Dominikanische Republik|11.3|120|18.47|-69.9|Santo Domingo|NA|56
218|Ecuador|18|118|-0.22|-78.5|Quito|SA|40
222|El Salvador|6.3|34|13.7|-89.2|San Salvador|NA|25
226|Äquatorialguinea|1.7|12|3.75|8.78|Malabo|AF|2
231|Äthiopien|126|160|9.03|38.74|Addis Abeba|AF|160
232|Eritrea|3.7|2.5|15.33|38.93|Asmara|AF|200
233|Estland|1.37|41|59.44|24.75|Tallinn|EU|7
242|Fidschi|0.93|5.5|-18.14|178.44|Suva|OC|4
246|Finnland|5.6|300|60.17|24.94|Helsinki|EU|24
250|Frankreich|68|3000|48.86|2.35|Paris|EU|205
262|Dschibuti|1.1|4|11.59|43.15|Dschibuti|AF|10
266|Gabun|2.4|20|0.39|9.45|Libreville|AF|5
268|Georgien|3.7|30|41.72|44.79|Tiflis|AS|21
270|Gambia|2.7|2.3|13.45|-16.58|Banjul|AF|1
275|Palästina|5.4|18|31.9|35.2|Ramallah|AS|1
276|Deutschland|84|4500|52.52|13.4|Berlin|EU|181
288|Ghana|34|76|5.6|-0.19|Accra|AF|16
296|Kiribati|0.13|0.3|1.33|172.98|Tarawa|OC|1
300|Griechenland|10.4|240|37.98|23.73|Athen|EU|142
308|Grenada|0.13|1.3|12.05|-61.75|St. George’s|NA|1
320|Guatemala|18|100|14.63|-90.5|Guatemala-Stadt|NA|18
324|Guinea|14|23|9.64|-13.58|Conakry|AF|10
328|Guyana|0.8|17|6.8|-58.16|Georgetown|SA|3
332|Haiti|11.7|20|18.54|-72.34|Port-au-Prince|NA|1
340|Honduras|10.5|34|14.07|-87.2|Tegucigalpa|NA|16
348|Ungarn|9.6|210|47.5|19.04|Budapest|EU|33
352|Island|0.38|30|64.15|-21.94|Reykjavík|EU|1
356|Indien|1430|3700|28.61|77.21|Neu-Delhi|AS|1455
360|Indonesien|278|1400|-6.2|106.85|Jakarta|AS|400
364|Iran|89|400|35.69|51.39|Teheran|AS|610
368|Irak|45|250|33.31|44.37|Bagdad|AS|193
372|Irland|5.2|550|53.35|-6.26|Dublin|EU|8
376|Israel|9.8|510|31.78|35.22|Jerusalem|AS|170
380|Italien|59|2250|41.9|12.5|Rom|EU|165
384|Elfenbeinküste|29|80|6.82|-5.28|Yamoussoukro|AF|27
388|Jamaika|2.8|19|18|-76.8|Kingston|NA|6
392|Japan|124|4200|35.68|139.69|Tokio|AS|247
398|Kasachstan|20|260|51.17|71.43|Astana|AS|39
400|Jordanien|11.3|50|31.95|35.93|Amman|AS|100
404|Kenia|55|105|-1.29|36.82|Nairobi|AF|24
408|Nordkorea|26|28|39.02|125.75|Pjöngjang|AS|1280
410|Südkorea|51.7|1700|37.57|126.98|Seoul|AS|500
414|Kuwait|4.3|160|29.37|47.98|Kuwait-Stadt|AS|17
417|Kirgisistan|7|14|42.87|74.59|Bischkek|AS|11
418|Laos|7.6|15|17.97|102.6|Vientiane|AS|29
422|Libanon|5.4|20|33.89|35.5|Beirut|AS|60
426|Lesotho|2.3|2.3|-29.31|27.48|Maseru|AF|2
428|Lettland|1.9|43|56.95|24.11|Riga|EU|7
430|Liberia|5.4|4.3|6.3|-10.8|Monrovia|AF|2
434|Libyen|6.9|50|32.89|13.19|Tripolis|AF|32
440|Litauen|2.8|78|54.69|25.28|Vilnius|EU|23
442|Luxemburg|0.66|85|49.61|6.13|Luxemburg|EU|1
450|Madagaskar|30|16|-18.88|47.51|Antananarivo|AF|13
454|Malawi|21|13|-13.96|33.79|Lilongwe|AF|11
458|Malaysia|34|430|3.14|101.69|Kuala Lumpur|AS|113
462|Malediven|0.52|6.6|4.18|73.51|Malé|AS|4
466|Mali|23|21|12.64|-8|Bamako|AF|21
470|Malta|0.54|21|35.9|14.51|Valletta|EU|2
478|Mauretanien|4.9|10|18.08|-15.98|Nouakchott|AF|16
480|Mauritius|1.26|14|-20.16|57.5|Port Louis|AF|2
484|Mexiko|129|1800|19.43|-99.13|Mexiko-Stadt|NA|280
496|Mongolei|3.4|20|47.92|106.92|Ulaanbaatar|AS|10
498|Moldau|2.5|16|47.01|28.86|Chișinău|EU|6
499|Montenegro|0.62|7|42.44|19.26|Podgorica|EU|2
504|Marokko|37.8|145|34.02|-6.83|Rabat|AF|196
508|Mosambik|33|21|-25.97|32.57|Maputo|AF|11
512|Oman|4.6|108|23.59|58.41|Maskat|AS|43
516|Namibia|2.6|12|-22.56|17.08|Windhoek|AF|10
520|Nauru|0.012|0.15|-0.55|166.92|Yaren|OC|1
524|Nepal|30|41|27.72|85.32|Kathmandu|AS|96
528|Niederlande|17.9|1100|52.37|4.9|Amsterdam|EU|34
548|Vanuatu|0.33|1|-17.73|168.32|Port Vila|OC|1
554|Neuseeland|5.2|250|-41.29|174.78|Wellington|OC|9
558|Nicaragua|7|17|12.13|-86.25|Managua|NA|12
562|Niger|27|17|13.51|2.11|Niamey|AF|33
566|Nigeria|224|360|9.07|7.4|Abuja|AF|143
578|Norwegen|5.5|490|59.91|10.75|Oslo|EU|25
583|Mikronesien|0.11|0.4|6.92|158.16|Palikir|OC|1
584|Marshallinseln|0.04|0.3|7.09|171.38|Majuro|OC|1
585|Palau|0.018|0.3|7.5|134.62|Ngerulmud|OC|1
586|Pakistan|240|340|33.68|73.05|Islamabad|AS|650
591|Panama|4.5|83|8.98|-79.52|Panama-Stadt|NA|12
598|Papua-Neuguinea|10.3|31|-9.44|147.18|Port Moresby|OC|4
600|Paraguay|6.9|43|-25.26|-57.58|Asunción|SA|14
604|Peru|34|268|-12.05|-77.04|Lima|SA|81
608|Philippinen|117|440|14.6|120.98|Manila|AS|145
616|Polen|37.6|840|52.23|21.01|Warschau|EU|164
620|Portugal|10.4|290|38.72|-9.14|Lissabon|EU|24
624|Guinea-Bissau|2.1|2|11.86|-15.6|Bissau|AF|4
626|Osttimor|1.4|2|-8.56|125.57|Dili|AS|2
634|Katar|2.7|235|25.29|51.53|Doha|AS|17
642|Rumänien|19|350|44.43|26.1|Bukarest|EU|71
643|Russland|144|2000|55.76|37.62|Moskau|EU|1150
646|Ruanda|14|14|-1.94|30.06|Kigali|AF|33
659|St. Kitts und Nevis|0.05|1.1|17.3|-62.72|Basseterre|NA|1
662|St. Lucia|0.18|2.4|14.01|-60.99|Castries|NA|1
670|St. Vincent und die Grenadinen|0.1|1|13.16|-61.22|Kingstown|NA|1
678|São Tomé und Príncipe|0.23|0.6|0.34|6.73|São Tomé|AF|1
682|Saudi-Arabien|36|1070|24.71|46.68|Riad|AS|257
686|Senegal|18|31|14.72|-17.47|Dakar|AF|19
688|Serbien|6.7|75|44.79|20.45|Belgrad|EU|28
690|Seychellen|0.12|2|-4.62|55.45|Victoria|AF|1
694|Sierra Leone|8.8|4|8.47|-13.23|Freetown|AF|9
702|Singapur|5.9|500|1.35|103.82|Singapur|AS|51
703|Slowakei|5.4|130|48.15|17.11|Bratislava|EU|13
704|Vietnam|99|430|21.03|105.85|Hanoi|AS|480
705|Slowenien|2.1|68|46.06|14.51|Ljubljana|EU|7
706|Somalia|18|11|2.04|45.34|Mogadischu|AF|20
710|Südafrika|62|380|-25.75|28.19|Pretoria|AF|73
716|Simbabwe|16.7|27|-17.83|31.05|Harare|AF|29
724|Spanien|48|1600|40.42|-3.7|Madrid|EU|123
728|Südsudan|11|5|4.85|31.58|Juba|AF|53
729|Sudan|48|30|15.5|32.56|Khartum|AF|104
740|Suriname|0.62|3.5|5.85|-55.2|Paramaribo|SA|2
748|Eswatini|1.2|4.6|-26.31|31.14|Mbabane|AF|3
752|Schweden|10.5|600|59.33|18.07|Stockholm|EU|25
756|Schweiz|8.8|880|46.95|7.45|Bern|EU|20
760|Syrien|23|9|33.51|36.29|Damaskus|AS|170
762|Tadschikistan|10|12|38.56|68.78|Duschanbe|AS|9
764|Thailand|71.8|510|13.76|100.5|Bangkok|AS|360
768|Togo|9|9|6.13|1.22|Lomé|AF|9
776|Tonga|0.1|0.5|-21.14|-175.2|Nukuʻalofa|OC|1
780|Trinidad und Tobago|1.5|28|10.66|-61.51|Port of Spain|NA|5
784|Vereinigte Arabische Emirate|9.5|510|24.45|54.38|Abu Dhabi|AS|65
788|Tunesien|12.4|48|36.81|10.18|Tunis|AF|36
792|Türkei|85|1100|39.93|32.86|Ankara|AS|355
795|Turkmenistan|6.5|60|37.96|58.33|Aşgabat|AS|36
800|Uganda|48|50|0.35|32.58|Kampala|AF|45
804|Ukraine|37|180|50.45|30.52|Kiew|EU|900
807|Nordmazedonien|1.8|15|42|21.43|Skopje|EU|8
818|Ägypten|112|400|30.04|31.24|Kairo|AF|440
826|Vereinigtes Königreich|68|3300|51.51|-0.13|London|EU|150
834|Tansania|67|80|-6.16|35.75|Dodoma|AF|27
840|Vereinigte Staaten|335|27000|38.9|-77.04|Washington|NA|1330
854|Burkina Faso|23|20|12.37|-1.53|Ouagadougou|AF|11
858|Uruguay|3.4|77|-34.9|-56.19|Montevideo|SA|22
860|Usbekistan|36|90|41.3|69.24|Taschkent|AS|48
862|Venezuela|28|97|10.49|-66.88|Caracas|SA|123
882|Samoa|0.22|0.9|-13.83|-171.76|Apia|OC|1
887|Jemen|34|21|15.37|44.19|Sanaa|AS|40
894|Sambia|20.5|28|-15.39|28.32|Lusaka|AF|15
Kosovo|Kosovo|1.8|10|42.66|21.17|Pristina|EU|3
028|Antigua und Barbuda|0.1|2|17.12|-61.85|St. John’s|NA|1
531|Curaçao|0.15|3|12.1|-68.9|Willemstad|NA|1`;

export interface CountryRow {
  key: string; name: string; pop: number; gdp: number; lat: number; lon: number; capital: string; cont: string; mil: number;
}

export const COUNTRY_TABLE: Map<string, CountryRow> = new Map();
for (const line of RAW.split('\n')) {
  const p = line.split('|');
  if (p.length < 9) continue;
  COUNTRY_TABLE.set(p[0], {
    key: p[0], name: p[1], pop: +p[2], gdp: +p[3], lat: +p[4], lon: +p[5], capital: p[6], cont: p[7], mil: +p[8],
  });
}

/** Abhängige Gebiete und Mikrostaaten werden einem Hauptland zugeschlagen. '' = neutrales Gebiet. */
export const MERGE: Record<string, string> = {
  '304': '208', '234': '208', '630': '840', '316': '840', '850': '840', '016': '840', '580': '840',
  '238': '826', '060': '826', '136': '826', '092': '826', '796': '826', '500': '826', '660': '826', '654': '826',
  '612': '826', '086': '826', '239': '826', '832': '826', '831': '826', '833': '826',
  '540': '250', '258': '250', '260': '250', '666': '250', '876': '250', '663': '250', '652': '250', '492': '250',
  '344': '156', '446': '156', '533': '531', '534': '531', '248': '246', 'Somaliland': '706', 'N. Cyprus': '196',
  'Siachen Glacier': '356', '574': '036', 'Indian Ocean Ter.': '036', '334': '036', '184': '554', '570': '554',
  '336': '380', '674': '380', '438': '756', '020': '724', '732': '', '010': '',
};

export const CONTINENT_NAMES: Record<string, string> = {
  EU: 'Europa', AS: 'Asien', AF: 'Afrika', NA: 'Nordamerika', SA: 'Südamerika', OC: 'Ozeanien',
};
