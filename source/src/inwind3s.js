/* The insides of the wind turbine: the layers and webs of its blades, the casting of its hub and the wall, flanges and platforms of
   its tower, as the wind turbine and the examples of its parts use them.
   What is published and what is not:
   - Blade: the layers, their thickness and places, the outline, twist and materials are those of the IEA 15 MW reference turbine (IEA
     Wind TCP Task 37, NREL/TP-5000-75698, 2020), from the turbine's data file IEA-15-240-RWT_VolturnUS-S.yaml in its public repository
     (Apache License 2.0), thinned out so that a straight line between the kept points misses none by more than a hair.
   - Tower: the width and the wall by height are Table 10 of the floater's report (NREL/TP-5000-76773, 2020). Its flanges and platforms are
     not published: they are a design made here, sized by a published rule (see flangeOf).
   - Hub: its width, 7.94 m, the main flange, half as wide and four times as thick as the shell, and that flange's length, 0.358 m, are in the
     turbine's report (section 5.2 and Table 5-2), so the shell is 0.358 / 4 m thick. Its arms, the plates in its blade openings and the rings of
     the pitch bearings are a design made here.
   No DOM. Units inside: m, N, Pa, kg. */
var WINDIN = (function (I) {
  'use strict';
  var PI = Math.PI, D2R = PI / 180;

  /* ---------- the published blade ----------
     Pairs of place along the span (0 root, 1 tip) and value: chord and nose (how far the nose lies ahead of the axis the blade turns about)
     in m, twist in degrees, thick the thickness of the outline as a part of the chord, then the thickness of the layers in mm. arcs: where the
     layers begin and end, as parts of the way round the outline from the tail over the suction side and the nose to the tail again: the end of
     the tail's reinforcement, the two edges of the spar cap, the start of the nose's reinforcement, the nose, the end of that reinforcement, the
     two edges of the spar cap on the pressure side and the start of the tail's reinforcement. foils: for each thickness the outline as
     triples of the way round, the place along the chord and the height, for a chord of 1. */
  var DATA = {
    L: 117, root: 5.2,
    chord: [0,5.2, .0204,5.209, .0408,5.238, .0612,5.293, .0816,5.367, .1224,5.54, .1429,5.622, .1633,5.693, .1837,5.743, .2041,5.765, .2245,5.756, .2449,5.703, .2653,5.605, .2857,5.472, .3061,5.323, .3265,5.166, .3469,5.019, .3673,4.886, .3878,4.768, .4286,4.541, .4898,4.208, .5306,3.999, .5714,3.803, .7755,2.881, .8163,2.691, .8367,2.592, .8571,2.489, .898,2.276, .9388,2.053, .9796,1.82, .985,1.78, .99,1.708, .995,1.472, 1,.5],
    nose: [0,2.624, .0204,2.552, .0612,2.403, .102,2.266, .1837,2.019, .2449,1.848, .3265,1.596, .3469,1.539, .3673,1.487, .4286,1.346, .4694,1.26, .5102,1.185, .5306,1.152, .5714,1.095, .5918,1.07, .6531,1.006, .7755,.893, .8571,.808, .9184,.737, .9592,.683, .9796,.655, .985,.645, .99,.622, .995,.539, 1,.184],
    twist: [0,15.59, .0204,15.59, .0408,15.41, .0612,14.95, .0816,14.26, .102,13.4, .1224,12.42, .1633,10.37, .1837,9.4, .2041,8.55, .2245,7.83, .2857,5.93, .3265,4.8, .3673,3.85, .4082,3.08, .449,2.41, .5102,1.56, .5714,.84, .6939,-.41, .7143,-.68, .7755,-1.62, .8163,-2.09, .8367,-2.16, .8571,-2.18, .898,-2.1, .9184,-2.02, .9592,-1.72, 1,-1.24],
    thick: [0,1, .0204,1, .0408,.9715, .0612,.8996, .0816,.8014, .102,.6937, .1224,.5934, .1429,.5176, .1633,.4731, .1837,.435, .2041,.4023, .2245,.3769, .2449,.3602, .2653,.3501, .3061,.3366, .4286,.304, .5918,.2538, .7143,.2193, .7347,.2148, .7551,.2118, .7755,.211, 1,.211],
    triax: [0,50, .0204,44.486, .0408,39.206, .0612,34.124, .102,24.49, .1224,19.385, .1429,14.596, .1633,10.343, .1837,7.15, .2041,5.007, .2245,3.764, .2449,3.02, .2653,2.478, .2857,2.158, .3061,2.05, .3469,2.001, .7959,2, .8163,1.903, .8367,1.689, .8571,1.378, .8776,1.154, .898,1.04, .9184,1.006, 1,1],
    carbon: [0,.1, .0204,1.93, .0408,5.88, .0612,12.21, .0816,20.34, .102,29.71, .1429,49.85, .1633,59.51, .1837,68.13, .2041,75.18, .2245,80.02, .2653,87.56, .2857,90.96, .3061,93.94, .3265,96.23, .3469,97.78, .3673,98.36, .3878,98.2, .4082,97.58, .4286,96.49, .4694,93.41, .5918,82.72, .6327,78.31, .6531,75.75, .6735,72.76, .6939,69.13, .7143,64.22, .7347,57.43, .7959,34.54, .8163,27.79, .8367,22.53, .8776,15.07, .9184,8.67, .9388,6, .9592,3.89, .9796,2.23, 1,1],
    edgeT: [0,0, .0816,0, .102,13.97, .1429,28.26, .1633,30.56, .2041,30, .5306,30, .551,29.79, .5918,21.55, .6122,17.04, .6327,12.27, .6531,7.95, .6939,4.33, .7143,3.39, .7551,2.15, .7959,.2, .8163,0, 1,0],
    edgeL: [0,0, .0816,0, .102,2.997, .7959,2.006, .8163,0, 1,0],
    foam: [0,0, .0816,0, .102,59.84, .7959,5.321, .8163,0, 1,0],
    webSkin: [0,0, .0816,0, .102,1.9964, .9388,.5198, .9592,0, 1,0],
    webFoam: [0,0, .0816,0, .102,42.909, .6122,20.1, .6327,20, .9388,20, .9592,0, 1,0],
    arcs: [0,.0535,.1777,.2328,.4709,.5,.5274,.6805,.7356,.9465, .0204,.0535,.1823,.2373,.4709,.5,.5274,.6761,.7311,.9465, .0408,.0535,.186,.242,.4709,.4999,.5274,.6731,.729,.9465, .0612,.0535,.1894,.2478,.4709,.4998,.5274,.6719,.7303,.9465, .0816,.0535,.1949,.256,.4709,.4995,.5274,.671,.732,.9465, .102,.0535,.2035,.267,.4709,.4991,.5274,.6692,.7328,.9465, .1224,.0554,.2149,.2805,.4696,.4988,.5279,.6659,.7315,.9446, .1429,.0565,.2275,.2944,.4689,.4986,.5284,.6609,.7278,.9435, .1633,.0574,.239,.3064,.4689,.4988,.5288,.6559,.7233,.9426, .2041,.0595,.2585,.3271,.4697,.5002,.5307,.6481,.7167,.9405, .2245,.0606,.2654,.335,.4694,.5003,.5312,.6447,.7142,.9394, .2449,.0617,.2703,.341,.4689,.5003,.5317,.6419,.7126,.9383, .2653,.0637,.2756,.3484,.4681,.5005,.5328,.6368,.7097,.9363, .2857,.0659,.2785,.3536,.4674,.5007,.5341,.6337,.7087,.9341, .3265,.0707,.2804,.3596,.466,.5012,.5364,.6318,.711,.9293, .4082,.078,.2859,.3752,.4618,.5015,.5412,.621,.7103,.922, .449,.0818,.2871,.381,.4599,.5016,.5433,.6169,.7109,.9182, .4898,.0859,.2889,.3886,.4566,.501,.5453,.6105,.7102,.9141, .5306,.0903,.2885,.3939,.4537,.5006,.5474,.6064,.7118,.9097, .6122,.0996,.2841,.4017,.4472,.4994,.5517,.5995,.7171,.9004, .6735,.1078,.2783,.4063,.4414,.4983,.5552,.5955,.7236,.8922, .7347,.1176,.2695,.4101,.4361,.4971,.5581,.5918,.7325,.8824, .7755,.1251,.2624,.4123,.436,.4968,.5577,.5904,.7402,.8749, .8367,.1251,.2496,.4161,.436,.4968,.5577,.5875,.7541,.8749, .8776,.1251,.2379,.4189,.436,.4968,.5577,.5847,.7658,.8749, .9184,.1251,.2244,.4219,.436,.4968,.5577,.5814,.779,.8749, .9388,.1251,.2192,.4212,.436,.4968,.5577,.5819,.784,.8749, 1,.1251,.2192,.4212,.436,.4968,.5577,.5819,.784,.8749],
    foils: [
      [.5, [0,1,0, .0046,.9994,.0109, .0159,.9767,.0254, .0322,.9434,.0452, .0542,.8974,.0704, .081,.8406,.0999, .1113,.7754,.1311, .1274,.7405,.1466, .1521,.6861,.1691, .1688,.6489,.1831, .1854,.6114,.1963, .202,.5738,.2083, .2264,.5179,.2239, .2422,.4813,.2324, .2575,.4454,.2392, .2723,.4105,.2444, .2934,.3604,.2491, .3067,.3287,.25, .3194,.2983,.2494, .3316,.2696,.2472, .3431,.2424,.2436, .3593,.2047,.2357, .3694,.1816,.2288, .3836,.1501,.2165, .3924,.1311,.2072, .4049,.1055,.192, .4165,.0834,.1755, .4238,.0705,.1638, .4309,.0589,.1517, .4376,.0486,.1395, .444,.0395,.127, .4502,.0316,.1147, .4562,.0247,.1022, .4674,.014,.0777, .4726,.0099,.066, .4779,.0066,.0539, .4865,.0031,.0337, .4961,.0006,.011, .5007,0,0, .5109,.0015,-.0243, .5165,.0031,-.0375, .5244,.0067,-.0559, .5346,.014,-.0791, .5456,.0249,-.103, .5515,.0318,-.1153, .5575,.0398,-.1271, .5638,.049,-.139, .5704,.0595,-.1507, .5773,.0712,-.1623, .5846,.0844,-.1736, .5962,.1069,-.1896, .6088,.1329,-.2045, .6177,.1522,-.2136, .6322,.1843,-.2259, .6425,.2079,-.2328, .659,.2464,-.2413, .6708,.2741,-.2454, .6832,.3035,-.2478, .6962,.3344,-.2487, .7098,.3668,-.2476, .7168,.3836,-.2464, .7313,.418,-.2422, .7388,.4356,-.2394, .7465,.4535,-.2359, .7622,.49,-.2271, .7786,.5272,-.2159, .7869,.5461,-.2095, .8127,.6031,-.1868, .8391,.6601,-.1601, .8657,.716,-.1304, .908,.8041,-.0814, .9305,.8519,-.0567, .944,.881,-.043, .9561,.9075,-.032, .9713,.9418,-.0204, .986,.976,-.0128, .9959,.9994,-.0097, 1,1,0]],
      [.36, [0,1,.013, .155,.6676,.1078, .1985,.5738,.1328, .2327,.4995,.1508, .2655,.4278,.1655, .2811,.3935,.1713, .2961,.3604,.1759, .3173,.3133,.1805, .3306,.2838,.1819, .3431,.2558,.182, .355,.2294,.1809, .3661,.2047,.1786, .3766,.1816,.1751, .3864,.1601,.1705, .3956,.1404,.1649, .4043,.1222,.1583, .4124,.1055,.1511, .4237,.0834,.139, .4341,.0645,.1258, .4466,.0439,.107, .4551,.0316,.0924, .4656,.0189,.0728, .4751,.0099,.0537, .4818,.0052,.0396, .4922,.0015,.0166, .4997,0,0, .5078,.0015,-.0182, .5172,.0053,-.0387, .5257,.0119,-.0564, .5351,.0218,-.0748, .5454,.0357,-.0932, .5569,.0541,-.1111, .5666,.0712,-.1242, .5772,.0915,-.1364, .589,.1151,-.1478, .5975,.1329,-.1547, .6114,.1625,-.1639, .6215,.1843,-.169, .6322,.2079,-.1732, .6436,.2331,-.1763, .6557,.26,-.1781, .6685,.2886,-.1785, .682,.3188,-.1773, .6891,.3344,-.176, .7037,.3668,-.1722, .7113,.3836,-.1695, .727,.418,-.1626, .7351,.4356,-.1584, .7519,.4716,-.1483, .7693,.5085,-.1364, .7963,.565,-.1154, .8607,.6976,-.0597, .8785,.7343,-.0451, .8954,.7699,-.0325, .9114,.8041,-.0221, .919,.8205,-.0179, .9334,.8519,-.0112, .9466,.881,-.007, .9585,.9075,-.005, .9892,.976,-.0025, 1,1,-.001]],
      [.33, [0,1,.0124, .0467,.9004,.0379, .159,.6616,.1006, .1975,.5792,.1207, .2322,.5047,.1371, .2629,.4384,.1498, .2783,.4051,.1552, .2936,.3716,.1597, .309,.338,.1632, .3205,.3126,.165, .3321,.2873,.1661, .3437,.2618,.1663, .3552,.2364,.1655, .3668,.211,.1634, .3784,.1857,.1599, .3862,.169,.1567, .3978,.1442,.1503, .4055,.128,.145, .4172,.1044,.1353, .4249,.0891,.1276, .4366,.0675,.1139, .4482,.0476,.0978, .4598,.0301,.0792, .4676,.0202,.0654, .4753,.0118,.0506, .4831,.0055,.0347, .4909,.0018,.0181, .4987,0,.001, .5065,.0017,-.0161, .5142,.0058,-.0325, .5221,.0127,-.0484, .5299,.0216,-.0631, .5377,.0322,-.0767, .5495,.0507,-.0949, .5613,.0714,-.1105, .5732,.0938,-.1238, .581,.1094,-.1314, .5929,.1336,-.1411, .6008,.1501,-.1465, .6127,.1754,-.1531, .6246,.201,-.1582, .6364,.2269,-.1617, .6483,.2529,-.1638, .6602,.2791,-.1646, .6681,.2965,-.1644, .68,.3226,-.1631, .6998,.3659,-.1585, .7196,.4088,-.151, .7315,.4344,-.1453, .7434,.4596,-.1386, .7632,.5013,-.1259, .787,.5505,-.1085, .8542,.6878,-.0532, .874,.7285,-.0379, .8977,.7781,-.0219, .9174,.8201,-.0114, .9292,.8457,-.0066, .941,.8714,-.0031, .9489,.8887,-.0016, .9608,.9147,-.0007, .9726,.9406,-.0015, .9804,.9578,-.003, .9883,.9749,-.0056, 1,1,-.0116]],
      [.301, [0,1,.0091, .0487,.8974,.0336, .158,.6676,.0904, .1935,.5926,.1073, .22,.5364,.119, .2544,.4632,.1323, .2869,.3935,.142, .3022,.3604,.1454, .317,.3287,.1476, .3377,.2838,.1489, .3506,.2558,.1484, .3628,.2294,.1467, .3743,.2047,.1439, .3851,.1816,.1401, .3953,.1601,.1354, .4048,.1404,.1298, .4136,.1222,.1236, .4259,.0978,.1132, .4369,.0768,.102, .4498,.0536,.0864, .4609,.0354,.0707, .4704,.0217,.0554, .4785,.0118,.0407, .4856,.0052,.0271, .4917,.0015,.0144, .4984,0,0, .5048,.0015,-.014, .5106,.0053,-.0259, .5192,.014,-.0422, .5275,.0249,-.0565, .5373,.0398,-.0717, .549,.0595,-.0877, .5627,.0844,-.1038, .5745,.1069,-.1155, .5875,.1329,-.1264, .5969,.1522,-.133, .607,.1732,-.1388, .6177,.1959,-.1438, .6291,.2203,-.1477, .6412,.2464,-.1504, .6607,.2886,-.1521, .6819,.3344,-.1503, .697,.3668,-.1469, .7048,.3836,-.1445, .7128,.4006,-.1417, .7292,.4356,-.1344, .7464,.4716,-.1253, .7642,.5085,-.1141, .7825,.5461,-.1013, .8013,.584,-.0872, .8483,.6789,-.0502, .8665,.716,-.0368, .8925,.7699,-.02, .9008,.7872,-.0156, .9165,.8205,-.0084, .924,.8365,-.0057, .9381,.8667,-.0018, .951,.8946,.0002, .9626,.9197,.0004, .9728,.9418,-.0006, .9816,.9607,-.0024, .9917,.9823,-.0056, 1,1,-.0091]],
      [.27, [0,1,.0065, .0507,.8943,.0298, .1631,.6603,.0835, .1979,.5877,.0989, .2287,.5229,.1113, .2596,.4579,.1219, .2905,.3924,.13, .3175,.3349,.1344, .3407,.2854,.1354, .3523,.2606,.1347, .3639,.2359,.1331, .3756,.2112,.1305, .3872,.1867,.1267, .3988,.1624,.1217, .4104,.1384,.1152, .4221,.1149,.1072, .4298,.0995,.101, .4415,.0771,.0901, .4531,.0558,.0773, .4609,.0425,.0674, .4726,.0241,.0505, .4803,.0137,.0379, .4879,.0054,.0238, .4918,.0025,.0161, .4956,.0006,.0081, .4995,0,-.0002, .5034,.0009,-.0084, .5074,.0036,-.0164, .5114,.0075,-.0241, .5154,.0122,-.0312, .5234,.0234,-.044, .5353,.0425,-.0608, .5471,.0631,-.0752, .5588,.0847,-.0878, .5706,.1074,-.0987, .5784,.1229,-.1051, .5902,.1466,-.1134, .602,.1709,-.1202, .6138,.1956,-.1256, .6217,.2122,-.1285, .6336,.2373,-.1317, .6454,.2625,-.1336, .6573,.2878,-.1345, .677,.3299,-.1335, .6968,.372,-.1298, .7165,.4137,-.1234, .7402,.4631,-.1127, .76,.5038,-.1015, .7797,.5439,-.0887, .8428,.6706,-.043, .8625,.7105,-.0295, .8862,.7591,-.0156, .9059,.8001,-.0066, .9177,.825,-.0025, .9295,.85,.0004, .9412,.8751,.0024, .953,.9002,.0031, .9648,.9253,.0025, .9765,.9504,.0007, .9883,.9753,-.0022, 1,1,-.0061]],
      [.241, [0,1,.0043, .0628,.8702,.0308, .1791,.6302,.0828, .2063,.5738,.094, .2333,.5179,.1041, .268,.4454,.1151, .2927,.3935,.121, .3161,.3444,.1246, .3379,.2983,.1257, .3515,.2696,.125, .3644,.2424,.1232, .3766,.2168,.1205, .3881,.1929,.117, .3988,.1707,.1127, .4088,.1501,.1078, .4182,.1311,.1023, .431,.1055,.0935, .4424,.0834,.084, .4555,.0589,.0711, .4665,.0395,.0583, .4757,.0247,.0459, .4832,.014,.0342, .4894,.0066,.0234, .4947,.0022,.0133, .501,0,0, .5065,.0022,-.0112, .5086,.0041,-.0153, .512,.0082,-.0213, .5196,.019,-.033, .5297,.0357,-.0462, .54,.0541,-.0579, .5492,.0712,-.0671, .5598,.0915,-.0765, .5718,.1151,-.0857, .5854,.1423,-.0944, .5952,.1625,-.0998, .6058,.1843,-.1045, .6172,.2079,-.1086, .6292,.2331,-.1119, .642,.26,-.1141, .6626,.3035,-.1154, .6849,.3505,-.1135, .7006,.3836,-.1102, .7171,.418,-.1052, .7256,.4356,-.102, .7431,.4716,-.0941, .7611,.5085,-.0845, .7797,.5461,-.0733, .8365,.6601,-.036, .8551,.6976,-.0246, .8818,.7523,-.0105, .8987,.7872,-.0036, .9068,.8041,-.0009, .9223,.8365,.0028, .9366,.8667,.005, .9499,.8946,.0056, .9618,.9197,.005, .9722,.9418,.0036, .9851,.9688,.0009, 1,1,-.0033]],
      [.211, [0,1,.0009, .0326,.933,.0125, .0704,.8557,.0273, .1097,.7754,.0439, .1902,.6114,.0794, .2359,.5179,.0973, .2624,.4632,.1061, .2879,.4105,.1127, .312,.3604,.117, .3347,.3133,.1185, .3488,.2838,.1179, .3623,.2558,.1161, .375,.2294,.1133, .387,.2047,.1094, .3983,.1816,.105, .4089,.1601,.0999, .4234,.1311,.0916, .4322,.1137,.0856, .4442,.0904,.0765, .4548,.0705,.0672, .464,.0536,.058, .4744,.0354,.0463, .4846,.0189,.0327, .4924,.0082,.0207, .496,.0041,.0143, .4982,.0022,.01, .5032,0,0, .5074,.0022,-.0086, .5114,.0067,-.0154, .5191,.019,-.0257, .5284,.0357,-.0358, .5383,.0541,-.0447, .5472,.0712,-.0518, .5575,.0915,-.059, .5693,.1151,-.0663, .5828,.1423,-.0733, .5927,.1625,-.0777, .6148,.2079,-.0854, .627,.2331,-.0885, .64,.26,-.0908, .6537,.2886,-.0922, .6682,.3188,-.0925, .6834,.3505,-.0915, .6993,.3836,-.089, .7159,.418,-.085, .7332,.4535,-.0791, .7511,.49,-.0715, .7695,.5272,-.0623, .826,.6411,-.0318, .8447,.6789,-.0223, .8719,.7343,-.0103, .8976,.7872,-.0016, .9214,.8365,.0038, .936,.8667,.0055, .9493,.8946,.0061, .9669,.9312,.0051, 1,1,-.0004]]
    ]
  };
  /* the materials of the blade's layers: stiffness along the span (1) and across it (2), in GPa, and kg/m3; a layer's strong way is along the span */
  var PLY = {
    gel: { E1: 3.44, E2: 3.44, G12: 1.323, G13: 1.323, G23: 1.323, nu: 0.3, rho: 1235 },
    triax: { E1: 28.7, E2: 16.6, G12: 8.4, G13: 3.49, G23: 3.49, nu: 0.5, rho: 1940 },
    carbon: { E1: 114.5, E2: 8.39, G12: 5.99, G13: 5.99, G23: 5.99, nu: 0.27, rho: 1220 },
    uni: { E1: 44.6, E2: 17, G12: 3.27, G13: 3.48, G23: 3.5, nu: 0.262, rho: 1940 },
    biax: { E1: 11.1, E2: 11.1, G12: 13.53, G13: 3.49, G23: 3.49, nu: 0.5, rho: 1940 },
    foam: { E1: 0.1292, E2: 0.1292, G12: 0.048947, G13: 0.048947, G23: 0.048947, nu: 0.32, rho: 130 }
  };
  var GEL = 0.001;   // the gelcoat on the outside (m)
  /* What Parameters lists for a blade with its layers: each entry's thickness is the largest that layer has anywhere, and typing another
     makes the layer thicker or thinner by the same share along the whole blade. E is the stiffness along the span; the other stiffnesses of
     the layer keep their share of it. */
  var LAYERS = [
    { key: 'triax', name: 'Blade skins, glass (each of two, at the root)', t: 0.05 },
    { key: 'carbon', name: 'Blade spar caps, carbon (thickest)', t: 0.09836 },
    { key: 'uni', name: 'Blade tail and nose, glass along the span (thickest)', t: 0.03056 },
    { key: 'biax', name: 'Blade webs, glass skins (each of two, thickest)', t: 0.0019964 },
    { key: 'foam', name: 'Blade panels and webs, foam core (thickest)', t: 0.05984 }];
  function layerMats() { return LAYERS.map(function (q) { var p = PLY[q.key]; return { name: q.name, t: q.t, E: p.E1 * 1e9, nu: p.nu, rho: p.rho }; }); }

  function at(tab, r) {
    var n = tab.length; if (r <= tab[0]) return tab[1];
    for (var i = 2; i < n; i += 2) if (r <= tab[i]) return tab[i - 1] + (tab[i + 1] - tab[i - 1]) * (r - tab[i - 2]) / (tab[i] - tab[i - 2]);
    return tab[n - 1];
  }
  function row(tab, w, r) {   // a table of w numbers a row, the first the place
    var n = tab.length / w, i = 1, k, out = []; while (i < n - 1 && r > tab[i * w]) i++;
    var a = (i - 1) * w, b = i * w, f = Math.max(0, Math.min(1, (r - tab[a]) / (tab[b] - tab[a])));
    for (k = 1; k < w; k++) out.push(tab[a + k] + f * (tab[b + k] - tab[a + k]));
    return out;
  }
  /* the outline for a chord of 1 at the way round s: [along the chord, up], for an outline `tk` as thick as its chord. Between two
     published outlines, and between the thickest one and the round root, each point goes straight from one to the other. */
  function outline(tk, s) {
    var F = DATA.foils, round = function (s) { return [0.5 + 0.5 * Math.cos(2 * PI * s), 0.5 * Math.sin(2 * PI * s)]; }, a, b, f, i;
    if (tk >= 1) return round(s);
    if (tk > F[0][0]) { a = round(s); b = row(F[0][1], 3, s); f = (1 - tk) / (1 - F[0][0]); }
    else { for (i = 1; i < F.length - 1 && tk < F[i][0]; i++); a = row(F[i - 1][1], 3, s); b = row(F[i][1], 3, s); f = Math.min(1, (F[i - 1][0] - tk) / (F[i - 1][0] - F[i][0])); }
    return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
  }
  /* A point of the outside of the blade at r along the span and s round the outline: [out along the span from the root, ahead (the way the
     nose looks), toward the suction side], in m. The tail is closed: its two sides meet half way between their published ends. The blade is
     straight: the 4 m that its tip is bent forward are left out, as the turbine leaves out the cone and the tilt of its rotor. */
  function skinPt(r, s) {
    var tk = at(DATA.thick, r), c = at(DATA.chord, r), q = outline(tk, s), a = at(DATA.twist, r) * D2R;
    if (s <= 0 || s >= 1) { var q0 = outline(tk, 0), q1 = outline(tk, 1); q = [(q0[0] + q1[0]) / 2, (q0[1] + q1[1]) / 2]; }
    var w = Math.max(0, Math.min(1, (r - 0.0204) / 0.08)), h = q[1] * c, p = w * at(DATA.nose, r) + (1 - w) * 0.5 * c - q[0] * c;   // the round root sits in the middle of its bearing
    return [r * DATA.L, p * Math.cos(a) + h * Math.sin(a), -p * Math.sin(a) + h * Math.cos(a)];
  }

  /* ---------- a stack of layers as one shell ----------
     Classical lamination theory: every layer in plane stress, straight normals. list: [[ply with E1 .. rho in Pa, thickness], ...] from the
     bottom (against the element's normal) up, z0: where the bottom lies from the plane of the nodes along the normal, probe: three numbers
     in the list. Gives the numbers the core takes (see lam3s.rs), without the direction, and `rec`: nine rows of six that turn the forces and
     moments of the shell into the stresses of three layers, each in the axes of the layers: at the top of the layer probe[0], in the middle
     of probe[1], and at the bottom of probe[2].
     Shear across the thickness: the energy of the shear that goes with bending, summed over the layers, so that a soft core counts as it should. */
  function stack(list, z0, probe) {
    var A = [0, 0, 0, 0], B = [0, 0, 0, 0], D = [0, 0, 0, 0], z = z0, L = [], at0 = {}, mt = 0, mr = 0, k;
    list.forEach(function (l, li) {
      var p = l[0], t = l[1]; if (!(t > 0)) return;
      var n21 = p.nu * p.E2 / p.E1, d = 1 - p.nu * n21, Q = [p.E1 / d, p.nu * p.E2 / d, p.E2 / d, p.G12], a = z, b = z + t;
      for (k = 0; k < 4; k++) { A[k] += Q[k] * t; B[k] += Q[k] * (b * b - a * a) / 2; D[k] += Q[k] * (b * b * b - a * a * a) / 3; }
      mt += p.rho * t; mr += p.rho * (b * b * b - a * a * a) / 3; L.push(at0[li] = { Q: Q, a: a, b: b, G: [p.G13, p.G23] }); z = b;
    });
    function shear(dir) {   // dir 0: bending along 1, 1: along 2
      var i = dir ? 2 : 0, zn = B[i] / A[i], Dn = D[i] - B[i] * B[i] / A[i], g = 0, sum = 0, GP = [-Math.sqrt(0.6), 0, Math.sqrt(0.6)], W = [5 / 9, 8 / 9, 5 / 9];
      L.forEach(function (l) {
        var E = l.Q[i], h = l.b - l.a, f = function (x) { return g - E * ((x * x - l.a * l.a) / 2 - zn * (x - l.a)); };
        for (var q = 0; q < 3; q++) { var v = f((l.a + l.b) / 2 + GP[q] * h / 2); sum += W[q] * h / 2 * v * v / l.G[dir]; }
        g = f(l.b);
      });
      return Dn * Dn / sum;
    }
    /* strains and curvatures from forces and moments: the 11 22 pairs as a table of four, the 12 pair as one of two */
    var M4 = [A[0], A[1], B[0], B[1], A[1], A[2], B[1], B[2], B[0], B[1], D[0], D[1], B[1], B[2], D[1], D[2]], V4 = inv(M4, 4), V2 = inv([A[3], B[3], B[3], D[3]], 2), rec = [];
    [[at0[probe[0]], at0[probe[0]].b], [at0[probe[1]], (at0[probe[1]].a + at0[probe[1]].b) / 2], [at0[probe[2]], at0[probe[2]].a]].forEach(function (q) {
      var Q = q[0].Q, zz = q[1], e1 = [], e2 = [], j;
      for (j = 0; j < 4; j++) { e1.push(V4[j] + zz * V4[8 + j]); e2.push(V4[4 + j] + zz * V4[12 + j]); }
      var r1 = e1.map(function (v, j) { return Q[0] * v + Q[1] * e2[j]; }), r2 = e1.map(function (v, j) { return Q[1] * v + Q[2] * e2[j]; });
      rec.push(r1[0], r1[1], 0, r1[2], r1[3], 0, r2[0], r2[1], 0, r2[2], r2[3], 0, 0, 0, Q[3] * (V2[0] + zz * V2[2]), 0, 0, Q[3] * (V2[1] + zz * V2[3]));
    });
    return { v: A.concat(B, D, [shear(0), shear(1), mt, mr]), rec: rec, t: z - z0, mid: (z + z0) / 2 };   // mid: how far the middle of the layers lies from the plane of the nodes
  }
  function inv(m, n) {
    var a = m.slice(), b = [], i, j, k; for (i = 0; i < n * n; i++) b.push(i % (n + 1) ? 0 : 1);
    for (i = 0; i < n; i++) {
      var p = i; for (j = i + 1; j < n; j++) if (Math.abs(a[j * n + i]) > Math.abs(a[p * n + i])) p = j;
      for (k = 0; k < n; k++) { var x = a[i * n + k]; a[i * n + k] = a[p * n + k]; a[p * n + k] = x; x = b[i * n + k]; b[i * n + k] = b[p * n + k]; b[p * n + k] = x; }
      var d = a[i * n + i]; for (k = 0; k < n; k++) { a[i * n + k] /= d; b[i * n + k] /= d; }
      for (j = 0; j < n; j++) if (j !== i) { var f = a[j * n + i]; if (f) for (k = 0; k < n; k++) { a[j * n + k] -= f * a[i * n + k]; b[j * n + k] -= f * b[i * n + k]; } }
    }
    return b;
  }
  /* the layers of one part of the blade at r, from the inside of the blade out: [ply, thickness in m], and the three whose stresses are
     shown: the outer skin, what lies in the middle (carbon, glass along the span or foam), and the inner skin; a web's two skins and its core */
  function layersAt(part, r) {
    if (part === 'web') { var s = at(DATA.webSkin, r) / 1e3; return { list: [['biax', s], ['foam', at(DATA.webFoam, r) / 1e3], ['biax', s]], probe: [2, 1, 0] }; }
    var tr = at(DATA.triax, r) / 1e3, m = part === 'cap' ? ['carbon', at(DATA.carbon, r) / 1e3] : part === 'tail' ? ['uni', at(DATA.edgeT, r) / 1e3] : part === 'nose' ? ['uni', at(DATA.edgeL, r) / 1e3] : ['foam', at(DATA.foam, r) / 1e3];
    return { list: [['triax', tr], m, ['triax', tr], ['gel', GEL]], probe: [2, m[1] > 1e-6 ? 1 : 2, 0] };
  }
  /* the plies as they stand with what is typed in Parameters: ms, five materials in the order of LAYERS */
  function plies(ms) {
    var out = { gel: scaled(PLY.gel, 1, PLY.gel.nu, PLY.gel.rho, 1) };
    LAYERS.forEach(function (q, i) { var p = PLY[q.key], m = ms[i]; out[q.key] = scaled(p, m.E / (p.E1 * 1e9), m.nu, m.rho, m.t / q.t); });
    return out;
  }
  function scaled(p, k, nu, rho, f) {
    var g = k * 1e9, n = Math.min(nu, 0.98 * Math.sqrt(p.E1 / p.E2));   // beyond that a layer would give energy when it is pulled
    return { E1: p.E1 * g, E2: p.E2 * g, G12: p.G12 * g, G13: p.G13 * g, G23: p.G23 * g, nu: n, rho: rho, f: f };
  }
  /* The laminates of a model: one for every part of the blade and every step along it, once for each blade, since it knows which way the
     blade points. add() notes the elements of a block, whose normals point out of the blade; done() makes model.lam; set() works the
     laminates out again for other materials. */
  function Layup() { this.want = []; this.of = []; this.kinds = []; this.keys = {}; }
  Layup.prototype.add = function (e, part, r, dir, blade) {
    var key = part + ':' + r.toFixed(6), k = this.keys[key], id = key + ':' + blade, i = this.keys[id];
    if (k === undefined) { k = this.keys[key] = this.kinds.length; this.kinds.push({ part: part, r: r }); }
    if (i === undefined) { i = this.keys[id] = this.want.length; this.want.push({ k: k, dir: dir }); }
    this.of.push([e, i]);
  };
  Layup.prototype.done = function (ne, ms) {
    var n = this.want.length, lam = { of: new Uint16Array(ne), n: n, sets: new Float64Array(20 * n), rec: new Float64Array(54 * n), t: new Float64Array(n), mid: new Float64Array(n), serial: 0 };
    this.of.forEach(function (q) { lam.of[q[0]] = q[1] + 1; }); this.of = null; this.lam = lam; this.set(ms); return lam;
  };
  Layup.prototype.set = function (ms) {
    var lam = this.lam, key = ms.slice(0, LAYERS.length).map(function (m) { return [m.E, m.nu, m.rho, m.t].join(); }).join(';');
    if (this.key === key) return; this.key = key; lam.serial++;
    var P = plies(ms), S = this.kinds.map(function (q) {
      var la = layersAt(q.part, q.r), T = 0, list = la.list.map(function (l) { var p = P[l[0]], t = l[1] * p.f; T += t; return [p, t]; });
      return stack(list, q.part === 'web' ? -T / 2 : -T, la.probe);   // a skin hangs inward from the plane of its nodes, a web stands about it
    });
    this.want.forEach(function (w, i) { var st = S[w.k]; lam.sets.set(st.v, 20 * i); lam.sets.set(w.dir, 20 * i + 16); lam.rec.set(st.rec, 54 * i); lam.t[i] = st.t; lam.mid[i] = st.mid; });
  };

  /* ---------- the mesh of a blade ---------- */
  /* elements over the parts of one side of the outline (tail, panel behind the cap, cap, panel ahead of it, nose), along the blade
     (root part, middle, tip), and across a web, at the three levels */
  var SIDE = [[1, 3, 1, 2, 1], [1, 5, 2, 3, 1], [1, 7, 2, 5, 1]], SPAN = [[4, 11, 2], [6, 20, 2], [10, 36, 2]], ACROSS = [1, 2, 3], WEB = [0.1, 0.95];
  var PARTS = ['tail', 'panel', 'cap', 'panel', 'nose'], SAY = ['tail', 'panel behind the cap', 'spar cap', 'panel ahead of the cap', 'nose'];
  function around(level) { var s = 0; SIDE[level].forEach(function (n) { s += n; }); return 2 * s; }
  function spanRows(level) {
    var n = SPAN[level], out = [], i, first = [[0, 0.02, 0.045, 0.07, 0.1], [0, 0.01, 0.02, 0.04, 0.06, 0.08, 0.1], [0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.09, 0.1]][level];
    out = first.slice(); for (i = 1; i <= n[1]; i++) out.push(WEB[0] + (WEB[1] - WEB[0]) * i / n[1]);
    for (i = 1; i <= n[2]; i++) out.push(WEB[1] + (1 - WEB[1]) * i / n[2]);
    return out;
  }
  /* the way round of every node of a section, from the tail over the pressure side to the nose and back over the suction side, so that the normals point out.
     On the round root the nodes stand evenly, as the bearing has them, and move to the edges of the layers by 7 % of the span, before the caps carry much. */
  function stations(level, r) {
    var a = row(DATA.arcs, 10, r), n = SIDE[level], N = around(level), out = [], i, j, w = Math.max(0, Math.min(1, (r - 0.02) / 0.05)); w = w * w * (3 - 2 * w);
    var P = [1, a[8], a[7], a[6], a[5], a[4]], S = [a[4], a[3], a[2], a[1], a[0], 0];
    [[P, n], [S, n.slice().reverse()]].forEach(function (q) { for (i = 0; i < 5; i++) for (j = 0; j < q[1][i]; j++) out.push(q[0][i] + (q[0][i + 1] - q[0][i]) * j / q[1][i]); });
    out.push(0);
    for (i = 0; i <= N; i++) out[i] = out[i] * w + (1 - i / N) * (1 - w);
    return out;
  }
  /* One blade into the mesh M: put(p) brings a point [out, ahead, toward the suction side] to its place, dir is the way the blade points
     there. mat: the number of the first of its five materials. LC: the Layup that takes its elements, no: the number of the blade in it. Gives the blocks, the nodes round
     the root and at the tip, and the blocks of the pressure side, which the wind meets. */
  function blade(M, level, put, dir, name, mat, LC, no) {
    var R = spanRows(level), n = SIDE[level], N = around(level), ST = R.map(function (r) { return stations(level, r); }), blocks = [], wind = [], at0 = 0, i, j;
    /* Flat elements between nodes on the outline would cut its curve short and make the section slimmer than it is, by a few per cent of its stiffness on a coarse mesh. So each
       node stands off the outline by the mean height of the curve over the elements beside it, at the edge of a spar cap over those of the cap, which carries most.
       The round root keeps its circle, to fit its bearing, and the tail its edge. */
    var capA = n[0] + n[1], capB = capA + n[2], PT = ST.map(function (st, j) {
      var r = R[j], out = [], h = [], i, q, w = Math.max(0, Math.min(1, (r - 0.02) / 0.08)), p = st.map(function (s, i) { return skinPt(r, s); });
      for (i = 0; i < N; i++) { var d = [0, 0]; for (q = 0; q < 6; q++) { var f = (q + 0.5) / 6, c = skinPt(r, st[i] + (st[i + 1] - st[i]) * f); d[0] += (c[1] - p[i][1] - (p[i + 1][1] - p[i][1]) * f) / 6; d[1] += (c[2] - p[i][2] - (p[i + 1][2] - p[i][2]) * f) / 6; } h.push(d); }
      for (i = 0; i <= N; i++) {
        var e = i > N / 2 ? N - i : i, sd = i > N / 2 ? 1 : 0, lo = h[Math.max(0, i - 1)], hi = h[Math.min(N - 1, i)], own = e === capA ? (sd ? lo : hi) : e === capB ? (sd ? hi : lo) : [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], g = i % N ? w : 0;
        out.push([p[i][0], p[i][1] + g * own[0], p[i][2] + g * own[1]]);
      }
      return out;
    });
    var pt = function (i, j) { return put(PT[j][i % N === 0 ? 0 : i]); };   // the first and the last node of a section are the tail
    var J = R.map(function (r, j) { return j; }), order = [0, 1, 2, 3, 4, 4, 3, 2, 1, 0], w0 = J.filter(function (j) { return R[j] === WEB[0]; })[0], w1 = J.filter(function (j) { return R[j] === WEB[1]; })[0];
    var MATOF = { tail: 2, panel: 4, cap: 1, nose: 2 };
    function lay(b, part, ni, rows) {
      for (var e = 0; e < b.ne; e++) { var jj = (e / ni) | 0; LC.add(b.e0 + e, part, (R[rows[jj]] + R[rows[jj + 1]]) / 2, dir, no || 0); }
      b.lam = part === 'web' ? [mat + 3, mat + 4] : [mat, mat + MATOF[part]]; b.outer = 1;   // the materials of its skins and of the layer in its middle
      blocks.push(b); return b;
    }
    order.forEach(function (p, q) {
      var ni = n[p], I0 = at0, S = []; for (i = 0; i <= ni; i++) S.push(I0 + i); at0 += ni;
      var b = lay(M.sheet(name + ' ' + SAY[p] + (q < 5 ? ', pressure side' : ', suction side'), S, J, pt, mat + MATOF[PARTS[p]]), PARTS[p], ni, J);
      if (q < 5) wind.push(b);
    });
    /* the webs stand at the edges of the caps, from 10 to 95 % of the span */
    var cut = [n[0] + n[1], n[0] + n[1] + n[2]], WJ = J.slice(w0, w1 + 1), na = ACROSS[level];
    [['web behind the caps', cut[0]], ['web ahead of the caps', cut[1]]].forEach(function (q) {
      var ia = q[1], ib = N - q[1], S = []; for (i = 0; i <= na; i++) S.push(i / na);
      lay(M.sheet(name + ' ' + q[0], S, WJ, function (s, j) { var a = pt(ia, j), b = pt(ib, j); return [0, 1, 2].map(function (k) { return s === 0 ? a[k] : s === 1 ? b[k] : a[k] + (b[k] - a[k]) * s; }); }, mat + 3), 'web', na, WJ);
    });
    var root = [], tip = []; for (i = 0; i < N; i++) { root.push(M.node(pt(i, 0))); tip.push(M.node(pt(i, R.length - 1))); }
    return { N: N, root: root, tip: tip, blocks: blocks, wind: wind, rows: R.length - 1 };
  }
  /* ---------- the blade as a beam ----------
     The stiffness and mass of one section, from the same outline and layers with 240 pieces round it: EA, the bending table about the
     middle of the stiffness in the turned axes (ahead a, toward the suction side s), the mass per metre and the turning inertia per metre. */
  function section(r, P, fine) {
    var a = row(DATA.arcs, 10, r), cuts = [0, a[0], a[1], a[2], a[3], a[5], a[6], a[7], a[8], 1], part = ['tail', 'panel', 'cap', 'panel', 'nose', 'panel', 'cap', 'panel', 'tail'], n = fine || 240, S = [0], i, k, seg = [];
    for (i = 0; i < 9; i++) { var m = Math.max(2, Math.round(n * (cuts[i + 1] - cuts[i]))); for (k = 1; k <= m; k++) { seg.push([S[S.length - 1], cuts[i] + (cuts[i + 1] - cuts[i]) * k / m, part[i]]); S.push(cuts[i] + (cuts[i + 1] - cuts[i]) * k / m); } }
    var o = { EA: 0, Ea: 0, Es: 0, Eaa: 0, Ess: 0, Eas: 0, m: 0, ma: 0, ms: 0, maa: 0, mss: 0 };
    function strip(p, q, part, web) {
      var da = q[1] - p[1], ds = q[2] - p[2], l = Math.hypot(da, ds), la = layersAt(part, r).list, z = 0; if (!(l > 0)) return;
      var na = -ds / l, ns = da / l;   // out of the blade, for a walk from the tail over the suction side to the nose
      if (web) la.forEach(function (x) { z -= x[1] * P[x[0]].f / 2; });
      la.forEach(function (x) {
        var y = P[x[0]], t = x[1] * y.f; if (!(t > 0)) return; var zc = z + t / 2; z += t;
        var ca = (p[1] + q[1]) / 2 - na * zc * (web ? 0 : 1), cs = (p[2] + q[2]) / 2 - ns * zc * (web ? 0 : 1), len = l * 1, A = len * t, w = y.E1 * A, g = y.rho * A;
        o.EA += w; o.Ea += w * ca; o.Es += w * cs; o.Eaa += w * (ca * ca + da * da / 12); o.Ess += w * (cs * cs + ds * ds / 12); o.Eas += w * (ca * cs + da * ds / 12);
        o.m += g; o.ma += g * ca; o.ms += g * cs; o.maa += g * (ca * ca + da * da / 12); o.mss += g * (cs * cs + ds * ds / 12);
      });
    }
    seg.forEach(function (q) { strip(skinPt(r, q[0]), skinPt(r, q[1]), q[2]); });
    if (r >= WEB[0] && r <= WEB[1]) [[a[1], a[7]], [a[2], a[6]]].forEach(function (q) { strip(skinPt(r, q[0]), skinPt(r, q[1]), 'web', true); });
    var ca = o.Ea / o.EA, cs = o.Es / o.EA;
    return { EA: o.EA, Iaa: o.Eaa - o.EA * ca * ca, Iss: o.Ess - o.EA * cs * cs, Ias: o.Eas - o.EA * ca * cs, m: o.m, a: ca, s: cs, ga: o.ma / o.m, gs: o.ms / o.m, turn: o.maa + o.mss };
  }
  /* How far one blade moves toward the suction side at the part x0 of its span, held at the root: beam theory, bending alone. ms: its five
     materials. F: a force that way at the tip, or, with `even`, spread evenly over the pressure side, as the wind does it. */
  function move(F, ms, x0, even) {
    var P = plies(ms), NS = 60, sum = 0, k, j, w = [], W = 0, L = DATA.L;
    if (even) for (k = 0; k < NS; k++) { var r = (k + 0.5) / NS, a = row(DATA.arcs, 10, r)[4], g = 0; for (j = 0; j < 40; j++) { var p = skinPt(r, a + (1 - a) * j / 40), q = skinPt(r, a + (1 - a) * (j + 1) / 40); g += Math.hypot(q[1] - p[1], q[2] - p[2]); } w.push(g); W += g; }
    for (k = 0; k < NS; k++) {
      var x = (k + 0.5) / NS, M = 0; if (x >= x0) break;
      if (even) { for (j = k; j < NS; j++) M += F * w[j] / W * L * ((j + 0.5) / NS - x) * (j === k ? 0 : 1); M += F * w[k] / W * L / NS / 8; } else M = F * L * (1 - x);
      var s = section(x, P, 120); sum += M * L * (x0 - x) / (s.Iss - s.Ias * s.Ias / s.Iaa) * L / NS;
    }
    return sum;
  }
  /* the stress along the blade in the carbon of the upper spar cap, its mean across the cap, at the part r of the length, under the same loads */
  function capStress(F, ms, r, even) {
    var P = plies(ms), NS = 200, W = 0, M = 0, L = DATA.L, k, a = row(DATA.arcs, 10, r), s = section(r, P, 160);
    if (even) for (k = 0; k < NS; k++) { var x = (k + 0.5) / NS, b = row(DATA.arcs, 10, x)[4], g = 0, j; for (j = 0; j < 20; j++) { var p = skinPt(x, b + (1 - b) * j / 20), q = skinPt(x, b + (1 - b) * (j + 1) / 20); g += Math.hypot(q[1] - p[1], q[2] - p[2]); } W += g; if (x > r) M += g * (x - r) * L; }
    M = even ? F * M / W : F * L * (1 - r);
    var la = layersAt('cap', r).list, c = [0, 0, 0], u = skinPt(r, a[1]), v = skinPt(r, a[2]), l = Math.hypot(v[1] - u[1], v[2] - u[2]), z = la[3][1] * P.gel.f + la[2][1] * P.triax.f + la[1][1] * P.carbon.f / 2, na = -(v[2] - u[2]) / l, ns = (v[1] - u[1]) / l;
    if (ns < 0) { na = -na; ns = -ns; }
    for (k = 0; k < 12; k++) { var m = skinPt(r, a[1] + (a[2] - a[1]) * (k + 0.5) / 12); c[1] += m[1] / 12; c[2] += m[2] / 12; }
    var pa = c[1] - z * na - s.a, ps = c[2] - z * ns - s.s, det = s.Iaa * s.Iss - s.Ias * s.Ias;   // a push toward the suction side presses that side together
    return -P.carbon.E1 * M * (s.Iaa * ps - s.Ias * pa) / det;
  }
  /* The lowest frequencies (Hz) of a beam held at one end that bends both ways, by beam elements with their even mass: at(r) gives the bending
     table and the mass per metre at the part r of its length L; mass: what sits on its end; S: the solver's small-matrix helpers. */
  function beamModes(at, L, count, mass, S) {
    var ne = 40, n = 4 * ne, l = L / ne, K = new Float64Array(n * n), M = new Float64Array(n * n), i, j, k, a, b;
    var kb = [12, 6 * l, -12, 6 * l, 6 * l, 4 * l * l, -6 * l, 2 * l * l, -12, -6 * l, 12, -6 * l, 6 * l, 2 * l * l, -6 * l, 4 * l * l], mb = [156, 22 * l, 54, -13 * l, 22 * l, 4 * l * l, 13 * l, -3 * l * l, 54, 13 * l, 156, -22 * l, -13 * l, -3 * l * l, -22 * l, 4 * l * l];
    for (i = 0; i < ne; i++) {
      var q = at((i + 0.5) / ne), c = [[q.Iaa, q.Ias], [q.Ias, q.Iss]];
      for (a = 0; a < 4; a++) for (b = 0; b < 4; b++) for (j = 0; j < 2; j++) for (k = 0; k < 2; k++) {
        var ra = 4 * (i - 1 + (a >> 1)) + 2 * j + (a & 1), rb = 4 * (i - 1 + (b >> 1)) + 2 * k + (b & 1); if (ra < 0 || rb < 0) continue;   // the first node is held
        K[ra * n + rb] += c[j][k] * kb[4 * a + b] / (l * l * l); if (j === k) M[ra * n + rb] += q.m * l / 420 * mb[4 * a + b];
      }
    }
    if (mass) [n - 4, n - 2].forEach(function (d) { M[d * n + d] += mass; });
    var p = count + 4, V = new Float64Array(n * p), Y = new Float64Array(n * p), w = null, it; S.chol(K, n);
    for (i = 0; i < n; i++) for (k = 0; k < p; k++) Y[i * p + k] = Math.sin((i + 1) * (k + 1) * 1.7) + (i % 4 === k % 4 ? 1 : 0);
    for (it = 0; it < 12; it++) {   // subspace iteration on the bending modes
      V.set(Y); for (k = 0; k < p; k++) S.cholSolve(K, n, V, k, p);
      var A = new Float64Array(p * p), B = new Float64Array(p * p), MV = new Float64Array(n * p);
      for (i = 0; i < n; i++) for (j = Math.max(0, i - 8); j < Math.min(n, i + 9); j++) { var m = M[i * n + j]; if (m) for (k = 0; k < p; k++) MV[i * p + k] += m * V[j * p + k]; }
      for (i = 0; i < n; i++) for (a = 0; a < p; a++) for (b = 0; b < p; b++) { A[a * p + b] += V[i * p + a] * Y[i * p + b]; B[a * p + b] += V[i * p + a] * MV[i * p + b]; }
      /* the small problem A x = w B x through the root of B, whose size runs over many decades: each vector is scaled first */
      var d = []; for (a = 0; a < p; a++) d.push(1 / Math.sqrt(B[a * p + a])); for (a = 0; a < p; a++) for (b = 0; b < p; b++) { A[a * p + b] *= d[a] * d[b]; B[a * p + b] *= d[a] * d[b]; }
      var e = S.jacobi(B, p), T = new Float64Array(p * p); for (a = 0; a < p; a++) for (b = 0; b < p; b++) T[a * p + b] = e.V[a * p + b] / Math.sqrt(Math.max(e.w[b], 1e-14));
      var H = mul(tr(T, p), mul(sym(A, p), T, p), p), f = S.jacobi(H, p), X = mul(T, f.V, p), o = f.w.map(function (x, i) { return i; }).sort(function (x, y) { return f.w[x] - f.w[y]; });
      w = o.map(function (i) { return f.w[i]; });
      for (i = 0; i < n; i++) for (k = 0; k < p; k++) { var s = 0; for (a = 0; a < p; a++) s += MV[i * p + a] * d[a] * X[a * p + o[k]]; Y[i * p + k] = s; }
    }
    return w.slice(0, count).map(function (x) { return Math.sqrt(Math.max(0, x)) / (2 * PI); });
  }
  function mul(A, B, n) { var C = new Float64Array(n * n), i, j, k; for (i = 0; i < n; i++) for (k = 0; k < n; k++) for (j = 0; j < n; j++) C[i * n + j] += A[i * n + k] * B[k * n + j]; return C; }
  function tr(A, n) { var C = new Float64Array(n * n), i, j; for (i = 0; i < n; i++) for (j = 0; j < n; j++) C[i * n + j] = A[j * n + i]; return C; }
  function sym(A, n) { var C = new Float64Array(n * n), i, j; for (i = 0; i < n; i++) for (j = 0; j < n; j++) C[i * n + j] = (A[i * n + j] + A[j * n + i]) / 2; return C; }
  function bladeModes(ms, count, S) { var P = plies(ms); return beamModes(function (r) { return section(r, P, 120); }, DATA.L, count, 0, S); }
  /* the same for the tower's published wall, with a mass on its top; E and rho as typed. wall alone, or with its flanges and platforms as `more` kg spread evenly */
  function towerModes(m, mass, more, count, S) {
    var H = CANS[CANS.length - 1][1];
    return beamModes(function (r) { var w = wallAt(r * H), t = tube(w); return { Iaa: m.E * t.I, Iss: m.E * t.I, Ias: 0, m: m.rho * t.A + (more || 0) / H }; }, H, count, mass, S);
  }
  function tube(w) { var a = w.D / 2, b = a - w.t; return { A: PI * (a * a - b * b), I: PI * (a * a * a * a - b * b * b * b) / 4 }; }
  /* how far the top of the published wall moves under a force across it, by bending and by the shear of a thin tube; rise: how far above the top the force acts */
  function towerMove(F, m, rise) {
    var H = CANS[CANS.length - 1][1], NS = 800, sum = 0, k, G = m.E / (2 * (1 + m.nu));
    for (k = 0; k < NS; k++) { var z = H * (k + 0.5) / NS, t = tube(wallAt(z)); sum += F * ((H - z) * (H - z + (rise || 0)) / (m.E * t.I) + 2 / (G * t.A)) * H / NS; }
    return sum;
  }
  /* mass of one blade (kg) by the same sections */
  function bladeMass(ms) { var P = plies(ms), NS = 117, s = 0, k; for (k = 0; k < NS; k++) s += section((k + 0.5) / NS, P, 120).m * DATA.L / NS; return s; }

  /* ---------- solid cells ----------
     Cells are kept apart from the mesh of plates: conn, eight nodes a cell, mat, the part's steel or iron, and blocks with their grids for
     the stresses. */
  function Cells() { this.conn = []; this.mat = []; this.blocks = []; }
  /* ni x nj x nk cells; id(i, j, k) gives the node. A block that comes out left-handed is walked the other way along its third direction. */
  Cells.prototype.grid = function (M, name, ni, nj, nk, id, mat) {
    var w = ni + 1, sl = w * (nj + 1), nodes = new Int32Array(sl * (nk + 1)), i, j, k, P = M.P, e0 = this.conn.length / 8;
    for (k = 0; k <= nk; k++) for (j = 0; j <= nj; j++) for (i = 0; i <= ni; i++) nodes[k * sl + j * w + i] = id(i, j, k);
    var v = function (a, b) { return [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]; }, a = v(nodes[0], nodes[1]), b = v(nodes[0], nodes[w]), c = v(nodes[0], nodes[sl]);
    if (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]) < 0) return this.grid(M, name, ni, nj, nk, function (i, j, k) { return id(i, j, nk - k); }, mat);
    for (k = 0; k < nk; k++) for (j = 0; j < nj; j++) for (i = 0; i < ni; i++) { var q = k * sl + j * w + i; this.conn.push(nodes[q], nodes[q + 1], nodes[q + w + 1], nodes[q + w], nodes[q + sl], nodes[q + sl + 1], nodes[q + sl + w + 1], nodes[q + sl + w]); this.mat.push(mat); }
    var o = { name: name, dim: [ni, nj, nk], e0: e0, ne: ni * nj * nk, nodes: nodes }; this.blocks.push(o); return o;
  };
  /* the volume of a cell with eight corners, whose faces may be warped: the mean of the two ways to cut it into five pieces of four corners, which turn every face's diagonal the other way */
  function cellVolume(X, conn, e) {
    var p = []; for (var c = 0; c < 8; c++) { var n = conn[8 * e + c]; p.push([X[3 * n], X[3 * n + 1], X[3 * n + 2]]); }
    var tet = function (a, b, c, d) { var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; return Math.abs(u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])) / 6; };
    return (tet(p[0], p[1], p[3], p[4]) + tet(p[1], p[2], p[3], p[6]) + tet(p[1], p[4], p[5], p[6]) + tet(p[3], p[4], p[6], p[7]) + tet(p[1], p[3], p[4], p[6]) +
      tet(p[1], p[0], p[2], p[5]) + tet(p[3], p[0], p[2], p[7]) + tet(p[4], p[0], p[5], p[7]) + tet(p[6], p[2], p[5], p[7]) + tet(p[0], p[2], p[5], p[7])) / 2;
  }

  /* ---------- the hub ----------
     A hollow casting: a round shell with an arm for each blade and an opening in front, stiffened inside by a plate across each blade opening,
     with a hole to climb through, and by the ring of the main flange at its back, where the shaft bolts on. On each arm sits the ring of the
     pitch bearing, and the round root of the blade on that. Sizes in m: R the outside of the shell, t its wall, arm the inner, middle and outer
     radius of an arm and of its bearing, top where the arm ends, plate the thickness of the plate across the opening and hole the radius of its
     hole, main the inner and outer radius of the main flange and its length, front the radius of the opening in front. */
  var HUB = { R: 3.97, t: 0.358 / 4, arm: [2.5, 2.6, 2.7], top: 3.57, plate: 0.06, hole: 0.7, main: [1.588, 1.985, 0.358], mainAt: 3.26, front: 1.2, mass: 190e3 };
  var IRON = { E: 118e9, nu: 0.3, rho: 7200 }, BEARING = { E: 205e9, nu: 0.3, rho: 7850 };
  /* The cells of the hub into C, its nodes into M. O: the middle of the hub; roots: for each blade the nodes of its root, evenly round a circle
     of radius HUB.arm[1] at R from the axis. The rotor turns about y; blade k points up, turned by 120 k degrees about y, as in rotorMesh.
     iron, steel: the numbers of the two materials. The shell is laid out as five patches, one round each arm and one round each opening on the
     axis, that meet on common nodes. Gives the nodes of the back of the main flange. */
  function hub(M, C, level, O, roots, iron, steel) {
    var H = HUB, N = roots[0].length, a = N / 4, nr = [1, 2, 3][level], nd = [1, 2, 3][level], na = [1, 1, 2][level], Ri = H.R - H.t, k;
    var frame = function (k) { var f = 2 * PI * k / 3, c = Math.cos(f), s = Math.sin(f); return { out: [s, 0, c], side: [c, 0, -s] }; };
    var node = function (p) { return M.node([p[0] + O[0], p[1] + O[1], p[2] + O[2]]); };
    /* the meeting line of the patches on the unit ball, seen from arm k: up and down at 60 degrees to each side, and arches toward the axis between */
    var LC = 32, LM = 51.5;
    var lat = function (lam) { return LC + (LM - LC) * (1 - lam * lam / 3600); };
    function onBall(F, lam, phi) { var c = Math.cos(phi * D2R), x = c * Math.cos(lam * D2R), y = c * Math.sin(lam * D2R); return [x * F.out[0] + y * F.side[0], Math.sin(phi * D2R), x * F.out[2] + y * F.side[2]]; }
    function border(F, i) {   // i = 0 at the lower corner on the side the arm's own side vector points to, then up, over, down and back
      i = (i % N + N) % N; var q = Math.floor(i / a), f = (i % a) / a;
      if (q === 0) return onBall(F, 60, -LC + 2 * LC * f);
      if (q === 1) return onBall(F, 60 - 120 * f, lat(60 - 120 * f));
      if (q === 2) return onBall(F, -60, LC - 2 * LC * f);
      return onBall(F, -60 + 120 * f, -lat(-60 + 120 * f));
    }
    function between(p, d, R, f) {   // on the ball of radius R, from the point p on it to the direction d
      var v = [0, 1, 2].map(function (j) { return p[j] / R * (1 - f) + d[j] * f; }), l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l * R, v[1] / l * R, v[2] / l * R];
    }
    for (k = 0; k < 3; k++) (function (k) {
      var F = frame(k), P = M.P, w = roots[k].map(function (n) {
        var x = P[3 * n] - O[0], y = P[3 * n + 1] - O[1], z = P[3 * n + 2] - O[2]; return { n: n, ang: Math.atan2(y, x * F.side[0] + z * F.side[2]) };
      }).sort(function (p, q) { return p.ang - q.ang; });
      /* the border's corner 0 looks 45 degrees down: start at the root node nearest to that */
      var s0 = 0, bd = 9; w.forEach(function (q, i) { var d = Math.abs(q.ang + PI / 4); if (d < bd) { bd = d; s0 = i; } });
      var ring = []; for (var i = 0; i < N; i++) ring.push(w[(s0 + i) % N]);
      var pt = function (i, rho, h) { var g = ring[i % N].ang, c = rho * Math.cos(g), s = rho * Math.sin(g); return [h * F.out[0] + c * F.side[0], s, h * F.out[2] + c * F.side[2]]; };
      var zo = Math.sqrt(H.R * H.R - H.arm[2] * H.arm[2]), zi = Math.sqrt(Ri * Ri - H.arm[2] * H.arm[2]), Z = [zi, zo, zo + H.plate], j;
      for (j = 1; j <= na; j++) Z.push(Z[2] + (H.top - Z[2]) * j / na);
      var nm = 'Hub arm ' + (k + 1);
      C.grid(M, nm, N, 2, Z.length - 1, function (i, j, q) { return node(pt(i, H.arm[j], Z[q])); }, iron);
      C.grid(M, 'Pitch bearing ' + (k + 1), N, 2, 1, function (i, j, q) { return q && j === 1 ? ring[i % N].n : node(pt(i, H.arm[j], q ? H.R : H.top)); }, steel);
      C.grid(M, 'Hub plate ' + (k + 1), N, nd, 1, function (i, j, q) { return node(pt(i, H.hole + (H.arm[0] - H.hole) * j / nd, Z[1 + q])); }, iron);
      C.grid(M, 'Hub shell ' + (k + 1), N, nr, 1, function (i, j, q) { var R = q ? H.R : Ri; return node(between(pt(i, H.arm[2], q ? zo : zi), border(F, i), R, j / nr)); }, iron);
    })(k);
    /* the two patches on the axis: their outer borders are the arches of the three arms */
    var n3 = 3 * a, back = [];
    [1, -1].forEach(function (sg) {
      var rh = sg > 0 ? H.main[1] : H.front;
      var arch = function (i) { i = (i % n3 + n3) % n3; var kk = Math.floor(i / a), l = -60 + 120 * (i % a) / a; return onBall(frame(kk), l, sg * lat(l)); };
      var hole = function (i, R) { var kk = Math.floor(((i % n3 + n3) % n3) / a), l = (-60 + 120 * (((i % n3) + n3) % a) / a) * D2R, F = frame(kk), c = rh * Math.cos(l), s = rh * Math.sin(l); return [c * F.out[0] + s * F.side[0], sg * Math.sqrt(R * R - rh * rh), c * F.out[2] + s * F.side[2]]; };
      C.grid(M, sg > 0 ? 'Hub shell, back' : 'Hub shell, front', n3, nr, 1, function (i, j, q) { var R = q ? H.R : Ri; return node(between(hole(i, R), arch(i), R, j / nr)); }, iron);
      if (sg < 0) return;
      var Y = [H.mainAt, Math.sqrt(Ri * Ri - rh * rh), Math.sqrt(H.R * H.R - rh * rh), H.mainAt + H.main[2]];
      var b = C.grid(M, 'Hub main flange', n3, 1, 3, function (i, j, q) { var h = hole(i, H.R), f = j ? 1 : H.main[0] / H.main[1]; return node([h[0] * f, Y[q], h[2] * f]); }, iron), seen = {};
      for (var i = 0; i < b.nodes.length; i++) if (Math.abs(M.P[3 * b.nodes[i] + 1] - O[1] - Y[3]) < 1e-6 && !seen[b.nodes[i]]) { seen[b.nodes[i]] = 1; back.push(b.nodes[i]); }
    });
    return { back: back, backAt: H.mainAt + H.main[2] };
  }

  /* ---------- the tower ----------
     Height above its foot (m), outer width (m) and wall (mm) of its ten cans, each 13 m (the top one 12.582 m), from Table 10 of the floater's report. */
  var CANS = [[0, 13, 10, 9.964, 82.954], [13, 26, 9.964, 9.967, 83.073], [26, 39, 9.967, 9.927, 82.799], [39, 52, 9.927, 9.528, 29.9], [52, 65, 9.528, 9.149, 27.842], [65, 78, 9.149, 8.945, 25.567], [78, 91, 8.945, 8.735, 22.854], [91, 104, 8.735, 8.405, 20.25], [104, 117, 8.405, 7.321, 18.339], [117, 129.582, 7.321, 6.5, 21.211]];
  var STEEL = { E: 200e9, nu: 0.261, rho: 7850 };   // Table 9 of the same report (E and G)
  function wallAt(z) { for (var i = 0; i < CANS.length - 1 && z > CANS[i][1]; i++); var c = CANS[i]; return { D: c[2] + (c[3] - c[2]) * (z - c[0]) / (c[1] - c[0]), t: c[4] / 1e3 }; }
  function wallMass(rho) { var s = 0; CANS.forEach(function (c) { var t = c[4] / 1e3; s += PI * ((c[2] + c[3]) / 2 - t) * t * (c[1] - c[0]) * rho; }); return s; }
  /* The ring flange that bolts two sections together, sized by the plastic hinge rule for L-flanges (Petersen's failure modes with
     Seidel's hinge beside the bolt), under the bending of the tower at the height z: the published thrust at rated wind (2.457 MN, the turbine's
     table of rotor performance) times 1.5 for gusts and the floater's motion and 1.35 for the load, less the weight above. The factor 1.5 and the
     bolt sizes are chosen here. Room for the tool gives the bolt 1.75 of its width from the wall and 1.25 times that arm to the flange's inner
     edge, as in published designs for 8 m towers; the bolts stand two widths apart. Gives w, how far the flange reaches in from the wall, and h,
     the height of one of the two (m). */
  var BOLT = { 80: 4344e-6, 72: 3460e-6, 64: 2676e-6 }, RNA = 1017e3;
  function flangeOf(z, d) {
    var W = wallAt(z), t = Math.max(W.t, wallAt(Math.max(0, z - 0.01)).t), D = W.D - t, Md = 1.35 * 1.5 * 2.457e6 * (129.582 + 5.418 - z), above = RNA; CANS.forEach(function (c) { var f = Math.max(0, Math.min(1, (c[1] - z) / (c[1] - c[0]))); above += f * PI * ((c[2] + c[3]) / 2) * c[4] / 1e3 * (c[1] - c[0]) * 7850; });
    var dm = d / 1e3, c = 2 * dm, line = 4 * Md / (PI * D * D) - 0.9 * above * 9.81 / (PI * D), Z = line * c, arm = t / 2 + 1.75 * dm, a = 1.25 * arm, fy = 315e6 / 1.1, Npl = c * t * fy;
    var Mwall = c * t * t / 4 * fy * Math.max(0, 1 - Z * Z / (Npl * Npl)), need = Math.max(0, Z * arm - Mwall), h = Math.max(1.5 * dm, Math.sqrt(4 * need / ((c - 1.075 * dm) * fy)));   // never flatter than one and a half bolts
    return { w: 1.75 * dm + a, h: h, bolts: Math.round(PI * (D - t - 3.5 * dm) / c), use: Z / Math.min(0.9 * 1e9 * BOLT[d] / 1.25, 0.9 * 1e9 * BOLT[d] / 1.25 * a / (a + arm) + Mwall / (a + arm)), d: d };
  }
  /* the heights of the flanges and their bolts, five sections of 26 m, under the 30 m between stiffening rings that the published sizing of this tower used; and the platforms */
  var JOINTS = [[0, 80], [26, 80], [52, 72], [78, 72], [104, 64], [129.582, 64]], PLATFORM = { t: 0.008, below: 1.5, hole: 0.9, beam: { type: 'T', hw: 0.25, tw: 0.008, bf: 0.15, tf: 0.012 } };
  /* The tower as solid cells, one through the wall. inside: with its flanges and platforms. z0: the height of its foot, wall and rest: the numbers of the materials of
     the wall and of the flanges, plate: the number of the platforms' plate in the mesh. The corners sit a little outside the round tube, so that the many-sided one
     bends, and weighs, as the round one does. */
  function tower(M, C, level, z0, inside, wall, rest, plate) {
    var nc = [16, 24, 32][level], al = 2 * PI / nc, fat = Math.pow(Math.sin(al) / al * (2 + Math.cos(al)) / 3, -0.25), H = 129.582, half = [1, 2, 4][level], rows = [], F = JOINTS.map(function (q) { var f = flangeOf(Math.min(q[0], H - 0.01), q[1]); return { z: q[0], w: f.w, h: f.h }; }), plats = [], i, j, s;
    function add(z, t) { rows.push({ z: z, t: t === undefined ? (wallAt(Math.max(0, z - 1e-6)).t + wallAt(Math.min(H, z + 1e-6)).t) / 2 : t }); }
    for (s = 0; s < 5; s++) {
      var lo = F[s], hi = F[s + 1], za = lo.z + (inside ? lo.h : 0), mid = 26 * s + 13, zb = hi.z - (inside ? hi.h : 0), zp = zb - PLATFORM.below, thin = CANS[2 * s + 1][4], thick = CANS[2 * s][4];
      if (!inside) { if (s === 0) add(0); }
      else { if (s) add(lo.z - lo.h); add(lo.z); if (za > lo.z) add(za); }
      var a = inside ? za : lo.z;
      if (thick > 1.2 * thin) { for (i = 1; i <= half; i++) add(a + (mid - 0.3 - a) * i / half, thick / 1e3); add(mid, thin / 1e3); }   // where the wall gets much thinner it tapers over 0.3 m, below the weld
      else for (i = 1; i <= half; i++) add(a + (mid - a) * i / half);
      var top = inside ? zp : hi.z; for (i = 1; i <= half; i++) add(mid + (top - mid) * i / half);
      if (inside) plats.push(rows.length - 1);
    }
    if (inside) { add(H - F[5].h); add(H); }
    var ring = function (i, q, inn) { var r = rows[q], D = wallAt(Math.min(H, r.z)).D, rr = (D / 2 - inn) * fat; return M.node([rr * Math.cos(al * (i % nc)), rr * Math.sin(al * (i % nc)), r.z + z0]); };
    var b = C.grid(M, 'Tower wall', nc, 1, rows.length - 1, function (i, j, q) { return ring(i, q, j ? 0 : rows[q].t); }, wall), out = { nc: nc, foot: [], footRing: [], top: [], topRing: [], joints: [], beams: [], plates: [], rows: rows.length };
    for (i = 0; i < nc; i++) { out.footRing.push(ring(i, 0, 0)); out.foot.push(ring(i, 0, 0), ring(i, 0, rows[0].t)); out.topRing.push(ring(i, rows.length - 1, 0)); out.top.push(ring(i, rows.length - 1, 0), ring(i, rows.length - 1, rows[rows.length - 1].t)); }
    if (!inside) return out;
    F.forEach(function (f, q) {
      var ks = []; rows.forEach(function (r, k) { if (Math.abs(r.z - f.z) <= f.h + 1e-9) ks.push(k); });
      if (q && q < 5) { var on = ks[ks.length >> 1]; out.joints.push({ z: Math.round(f.z), ring: seq(nc - 1).map(function (i) { return ring(i, on, 0); }) }); }
      var tw = Math.max.apply(null, ks.map(function (k) { return rows[k].t; }));
      C.grid(M, q === 0 ? 'Tower foot flange' : q === 5 ? 'Tower top flange' : 'Tower flange ' + q, nc, 1, ks.length - 1, function (i, j, k) { return ring(i, ks[k], j ? rows[ks[k]].t : tw + f.w); }, rest);
    });
    /* a platform under each flange, to reach its bolts: a plate with a hole for the ladder and the lift, on eight beams and a ring round the hole */
    var nr = [2, 2, 3][level];
    plats.forEach(function (q, p) {
      var r = rows[q], R1 = (wallAt(r.z).D / 2 - r.t) * fat, R0 = PLATFORM.hole, step = nc / 8, id = function (i, j) { if (j === nr) return ring(i, q, r.t); var x = R0 + (R1 - R0) * j / nr; return M.node([x * Math.cos(al * (i % nc)), x * Math.sin(al * (i % nc)), r.z + z0]); };
      out.plates.push(M.sheet('Tower platform ' + (p + 1), seq(nc), seq(nr), function (i, j) { var n = id(i, j); return [M.P[3 * n], M.P[3 * n + 1], M.P[3 * n + 2]]; }, plate, { wrap: true }));
      for (var i = 0; i < nc; i += step) for (var j = 0; j < nr; j++) out.beams.push([id(i, j), id(i, j + 1)]);
      for (i = 0; i < nc; i++) out.beams.push([id(i, 0), id(i + 1, 0)]);
    });
    return out;
  }
  function seq(n) { var a = []; for (var i = 0; i <= n; i++) a.push(i); return a; }
  /* the beams under the platforms as parts of a model: t is the plate's thickness, m the material typed for it */
  function platformBeams(list, m) {
    var p = I.props(PLATFORM.beam), sec = Object.assign({ kind: 'T', hw: PLATFORM.beam.hw, tw: PLATFORM.beam.tw, bf: PLATFORM.beam.bf, tf: PLATFORM.beam.tf }, { A: p.A, Iy: p.Iz, Iz: p.Iy, J: p.J, Asy: p.Asz, Asz: p.Asy, yc: p.yc });
    return list.map(function (q) { return { kind: 'beam', a: q[0], b: q[1], sec: sec, E: m.E, nu: m.nu, rho: m.rho, up: [0, 0, -1], off: [0, 0, -(m.t / 2 + p.yc)], role: 'platform', cut: true }; });
  }

  return { DATA: DATA, PLY: PLY, LAYERS: LAYERS, layerMats: layerMats, plies: plies, layersAt: layersAt, stack: stack, skinPt: skinPt, Layup: Layup, blade: blade, around: around, HUB: HUB, IRON: IRON, BEARING: BEARING, Cells: Cells, cellVolume: cellVolume, hub: hub, CANS: CANS, STEEL: STEEL, wallAt: wallAt, wallMass: wallMass, flangeOf: flangeOf, JOINTS: JOINTS, PLATFORM: PLATFORM, tower: tower, platformBeams: platformBeams, section: section, move: move, capStress: capStress, RNA: RNA, bladeModes: bladeModes, beamModes: beamModes, towerModes: towerModes, towerMove: towerMove, tube: tube, bladeMass: bladeMass, spanRows: spanRows };
})(typeof FLOATIN !== 'undefined' ? FLOATIN : require('./inside3s.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = WINDIN;
