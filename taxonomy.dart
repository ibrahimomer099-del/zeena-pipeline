import 'models/product.dart';

/// The Sundus category tree — 5 departments, 63 categories.
///
/// This is deliberately a **merchandising** tree, not a supplier one. The
/// earlier version mirrored Styli's own 289-node taxonomy: technically correct,
/// and lifeless. Shoppers do not think in supplier hierarchies.
///
/// The structure here follows what the established competitor in this exact
/// market actually ships, read from their live app. The instructive part is how
/// they name things:
///
///   * occasions, not garment types — أزياء العمل, قمصان المكتب, ساعات للدوام
///   * moments — وقت القهوة, جمعات عائلية
///   * brands people search for — سيرافي, شي جلام, الجمال الكوري
///   * licensed characters — half their kids section
///
/// Every category maps to a keyword filter over the supplier's product URLs
/// (see `sundus-ingest/src/categories.json`), so a category is a query, not a
/// hand-maintained list. Adding one is a line of config, not an app release.
abstract final class Taxonomy {
  static const channels = <Channel>[
    Channel(id: 'women', name: 'النساء', nameEn: 'Women', categories: _women),
    Channel(id: 'kids', name: 'أطفال', nameEn: 'Kids', categories: _kids),
    Channel(id: 'men', name: 'الرجال', nameEn: 'Men', categories: _men),
    Channel(
      id: 'beauty',
      name: 'الجمال',
      nameEn: 'Beauty',
      categories: _beauty,
    ),
    Channel(id: 'home', name: 'المنزل', nameEn: 'Home', categories: _home),
  ];

  static Channel channelById(String id) =>
      channels.firstWhere((c) => c.id == id, orElse: () => channels.first);

  /// Flat list of every leaf, used by search and by the demo generator.
  static List<Subcategory> get allSubcategories => [
    for (final ch in channels)
      for (final cat in ch.categories) ...cat.subs,
  ];

  /// Every leaf inside one department, so a department's screens never surface
  /// items belonging to another.
  static List<Subcategory> subcategoriesOf(String channelId) => [
    for (final cat in channelById(channelId).categories) ...cat.subs,
  ];

  /// The leaves under one section. Leaves stopped being a screen — a shopper
  /// taps a section and gets its goods — but they are still how ingestion files
  /// products, so a section has to be able to gather its own.
  static List<Subcategory> subsOfCategory(String categoryId) {
    for (final ch in channels) {
      for (final cat in ch.categories) {
        if (cat.id == categoryId) return cat.subs;
      }
    }
    return const [];
  }

  static Subcategory? subcategoryById(String id) {
    for (final s in allSubcategories) {
      if (s.id == id) return s;
    }
    return null;
  }

  static Category? parentOf(String subId) {
    for (final ch in channels) {
      for (final cat in ch.categories) {
        if (cat.subs.any((s) => s.id == subId)) return cat;
      }
    }
    return null;
  }

  static String? channelIdOf(String subId) {
    for (final ch in channels) {
      for (final cat in ch.categories) {
        if (cat.subs.any((s) => s.id == subId)) return ch.id;
      }
    }
    return null;
  }

  /// How items in this leaf are sized.
  ///
  /// Derived from position in the tree rather than declared on every leaf — the
  /// position already carries the answer, and a rule cannot drift out of sync
  /// with the tree the way dozens of hand-set fields would.
  static SizeScale sizeScaleOf(String subId) {
    final channelId = channelIdOf(subId);
    final category = parentOf(subId)?.id ?? '';

    if (channelId == 'beauty' || channelId == 'home') return SizeScale.none;

    final isShoes = category.contains('shoes') || subId.contains('shoes');

    if (channelId == 'kids') {
      if (isShoes) return SizeScale.shoesKids;
      if (category.contains('baby')) return SizeScale.babyMonths;
      return SizeScale.kidsYears;
    }

    if (isShoes) {
      return channelId == 'men' ? SizeScale.shoesMen : SizeScale.shoesWomen;
    }

    // Bags, watches and jewellery come in one size.
    const oneSize = {'w-bags', 'w-jewellery', 'm-watches', 'm-accessories'};
    if (oneSize.contains(category)) return SizeScale.oneSize;

    return SizeScale.clothing;
  }

  // ---------------------------------------------------------------- النساء

  static const _women = <Category>[
    // Filled from real sales figures by sundus-ingest/src/build-dynamic.js, not
    // hand-picked. Kept first in every channel because it is the only section
    // where every item is known to sell.
    Category(
      id: 'w-bestsellers',
      name: 'الأكثر مبيعاً',
      nameEn: 'Best Sellers',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'w-bestsellers-all',
          name: 'الأكثر مبيعاً',
          nameEn: 'Best Sellers',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'w-modest',
      name: 'عبايات وجلابيات',
      nameEn: 'Abayas & Jalabiyas',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'w-modest-abaya',
          name: 'عبايات',
          nameEn: 'Abayas',
          swatch: 7,
        ),
        Subcategory(
          id: 'w-modest-jalabiya',
          name: 'جلابيات',
          nameEn: 'Jalabiyas',
          swatch: 4,
        ),
        Subcategory(
          id: 'w-modest-kaftan',
          name: 'قفطان',
          nameEn: 'Kaftans',
          swatch: 3,
        ),
        Subcategory(
          id: 'w-modest-hijab',
          name: 'طرح وشيلان',
          nameEn: 'Hijabs & Shaylas',
          swatch: 6,
        ),
      ],
    ),
    Category(
      id: 'w-dresses',
      name: 'فساتين',
      nameEn: 'Dresses',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'w-dresses-maxi',
          name: 'فساتين طويلة',
          nameEn: 'Maxi Dresses',
          swatch: 4,
        ),
        Subcategory(
          id: 'w-dresses-midi',
          name: 'فساتين ميدي',
          nameEn: 'Midi Dresses',
          swatch: 0,
        ),
        Subcategory(
          id: 'w-dresses-occasion',
          name: 'فساتين مناسبات',
          nameEn: 'Occasion Dresses',
          swatch: 7,
        ),
      ],
    ),
    // 1,174 co-ords were being built, priced, photographed and uploaded every
    // run, and no customer could reach a single one: build-tree.js only serves
    // leaves that appear here, and this one never did.
    Category(
      id: 'w-sets',
      name: 'أطقم منسقة',
      nameEn: 'Co-ords',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'w-sets-coords',
          name: 'أطقم منسقة',
          nameEn: 'Co-ords',
          swatch: 2,
        ),
      ],
    ),
    Category(
      id: 'w-tops',
      name: 'توبات وقمصان',
      nameEn: 'Tops & Shirts',
      swatch: 0,
      subs: [
        Subcategory(
          id: 'w-tops-blouses',
          name: 'بلوزات',
          nameEn: 'Blouses',
          swatch: 0,
        ),
        Subcategory(
          id: 'w-tops-shirts',
          name: 'قمصان',
          nameEn: 'Shirts',
          swatch: 3,
        ),
        Subcategory(
          id: 'w-tops-tshirts',
          name: 'تيشيرتات',
          nameEn: 'T-Shirts',
          swatch: 6,
        ),
      ],
    ),
    Category(
      id: 'w-denim',
      name: 'جينز وبناطيل',
      nameEn: 'Jeans & Trousers',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'w-denim-jeans',
          name: 'جينز',
          nameEn: 'Jeans',
          swatch: 5,
        ),
        Subcategory(
          id: 'w-denim-joggers',
          name: 'بناطيل جوغرز',
          nameEn: 'Joggers',
          swatch: 2,
        ),
        Subcategory(
          id: 'w-denim-trousers',
          name: 'بناطيل',
          nameEn: 'Trousers',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'w-skirts',
      name: 'تنانير',
      nameEn: 'Skirts',
      swatch: 6,
      subs: [
        Subcategory(
          id: 'w-skirts-maxi',
          name: 'تنانير طويلة',
          nameEn: 'Maxi Skirts',
          swatch: 6,
        ),
        Subcategory(
          id: 'w-skirts-midi',
          name: 'تنانير ميدي',
          nameEn: 'Midi Skirts',
          swatch: 4,
        ),
      ],
    ),
    Category(
      id: 'w-workwear',
      name: 'ملابس العمل',
      nameEn: 'Workwear',
      swatch: 3,
      subs: [
        Subcategory(
          id: 'w-work-sets',
          name: 'أطقم منسقة',
          nameEn: 'Co-ord Sets',
          swatch: 3,
        ),
        Subcategory(
          id: 'w-work-blazers',
          name: 'بليزر',
          nameEn: 'Blazers',
          swatch: 5,
        ),
        Subcategory(
          id: 'w-work-shirts',
          name: 'قمصان مكتب',
          nameEn: 'Office Shirts',
          swatch: 0,
        ),
      ],
    ),
    Category(
      id: 'w-activewear',
      name: 'ملابس رياضية',
      nameEn: 'Activewear',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'w-active-sets',
          name: 'أطقم رياضية',
          nameEn: 'Activewear Sets',
          swatch: 2,
        ),
        Subcategory(
          id: 'w-active-leggings',
          name: 'ليقنز',
          nameEn: 'Leggings',
          swatch: 0,
        ),
        Subcategory(
          id: 'w-active-tops',
          name: 'توبات رياضية',
          nameEn: 'Sports Tops',
          swatch: 4,
        ),
      ],
    ),
    Category(
      id: 'w-sleep',
      name: 'بيجامات وملابس منزلية',
      nameEn: 'Sleepwear & Loungewear',
      swatch: 1,
      subs: [
        Subcategory(
          id: 'w-sleep-pyjamas',
          name: 'بيجامات',
          nameEn: 'Pyjamas',
          swatch: 1,
        ),
        Subcategory(
          id: 'w-sleep-lounge',
          name: 'ملابس منزلية',
          nameEn: 'Loungewear',
          swatch: 6,
        ),
      ],
    ),
    Category(
      id: 'w-bags',
      name: 'شنط',
      nameEn: 'Bags',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'w-bags-hand',
          name: 'شنط يد',
          nameEn: 'Handbags',
          swatch: 7,
        ),
        Subcategory(
          id: 'w-bags-shoulder',
          name: 'شنط كتف',
          nameEn: 'Shoulder Bags',
          swatch: 5,
        ),
        Subcategory(
          id: 'w-bags-tote',
          name: 'شنط توت',
          nameEn: 'Tote Bags',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'w-backpacks',
      name: 'شنط ظهر',
      nameEn: 'Backpacks',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'w-backpacks-all',
          name: 'شنط ظهر',
          nameEn: 'Backpacks',
          swatch: 5,
        ),
      ],
    ),
  ];

  // ----------------------------------------------------------------- أطفال

  static const _kids = <Category>[
    Category(
      id: 'k-bestsellers',
      name: 'الأكثر مبيعاً',
      nameEn: 'Best Sellers',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'k-bestsellers-all',
          name: 'الأكثر مبيعاً',
          nameEn: 'Best Sellers',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'k-girls-dresses',
      name: 'فساتين بناتي',
      nameEn: 'Girls Dresses',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'k-girls-dresses-all',
          name: 'فساتين كاجوال',
          nameEn: 'Casual Dresses',
          swatch: 4,
        ),
      ],
    ),
    Category(
      id: 'k-girls-sets',
      name: 'أطقم بناتي',
      nameEn: 'Girls Sets',
      swatch: 6,
      subs: [
        Subcategory(
          id: 'k-girls-sets-all',
          name: 'أطقم',
          nameEn: 'Sets',
          swatch: 6,
        ),
      ],
    ),
    Category(
      id: 'k-tops',
      name: 'بلايز وتيشيرتات',
      nameEn: 'Tops & T-Shirts',
      swatch: 0,
      subs: [
        Subcategory(id: 'k-tops-all', name: 'بلايز', nameEn: 'Tops', swatch: 0),
      ],
    ),
    Category(
      id: 'k-boys-sets',
      name: 'أطقم أولادي',
      nameEn: 'Boys Sets',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'k-boys-sets-all',
          name: 'أطقم أولادي',
          nameEn: 'Boys Sets',
          swatch: 7,
        ),
      ],
    ),
    Category(
      id: 'k-rompers',
      name: 'رومبرز',
      nameEn: 'Rompers',
      swatch: 1,
      subs: [
        Subcategory(
          id: 'k-rompers-all',
          name: 'رومبرز',
          nameEn: 'Rompers',
          swatch: 1,
        ),
      ],
    ),
    Category(
      id: 'k-bodysuits',
      name: 'بودي سوت',
      nameEn: 'Bodysuits',
      swatch: 3,
      subs: [
        Subcategory(
          id: 'k-bodysuits-all',
          name: 'بودي سوت',
          nameEn: 'Bodysuits',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'k-outerwear',
      name: 'جاكيتات',
      nameEn: 'Outerwear',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'k-outerwear-all',
          name: 'جاكيتات',
          nameEn: 'Jackets',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'k-sleep',
      name: 'أطقم بيجامات',
      nameEn: 'Sleepwear',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'k-sleep-all',
          name: 'أطقم بيجامات',
          nameEn: 'Pyjama Sets',
          swatch: 2,
        ),
      ],
    ),
    Category(
      id: 'k-shoes',
      name: 'أحذية أطفال',
      nameEn: 'Kids Shoes',
      swatch: 0,
      subs: [
        Subcategory(
          id: 'k-shoes-all',
          name: 'أحذية سنيكرز',
          nameEn: 'Sneakers',
          swatch: 0,
        ),
      ],
    ),
    // Licensed characters — half the competitor's kids section, and the part
    // children actually ask for by name.
    Category(
      id: 'k-stitch',
      name: 'ليلو وستيتش',
      nameEn: 'Lilo & Stitch',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'k-stitch-all',
          name: 'ليلو وستيتش',
          nameEn: 'Lilo & Stitch',
          swatch: 2,
        ),
      ],
    ),
    Category(
      id: 'k-hellokitty',
      name: 'هالو كيتي',
      nameEn: 'Hello Kitty',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'k-hellokitty-all',
          name: 'هالو كيتي',
          nameEn: 'Hello Kitty',
          swatch: 4,
        ),
      ],
    ),
    Category(
      id: 'k-mickey',
      name: 'ميكي ماوس',
      nameEn: 'Mickey Mouse',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'k-mickey-all',
          name: 'ميكي ماوس',
          nameEn: 'Mickey Mouse',
          swatch: 7,
        ),
      ],
    ),
    Category(
      id: 'k-princess',
      name: 'باربي والأميرات',
      nameEn: 'Barbie & Princess',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'k-princess-all',
          name: 'باربي والأميرات',
          nameEn: 'Barbie & Princess',
          swatch: 4,
        ),
      ],
    ),
    Category(
      id: 'k-mermaid',
      name: 'حورية البحر',
      nameEn: 'Mermaid',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'k-mermaid-all',
          name: 'حورية البحر',
          nameEn: 'Mermaid',
          swatch: 2,
        ),
      ],
    ),
    Category(
      id: 'k-frozen',
      name: 'فروزن',
      nameEn: 'Frozen',
      swatch: 6,
      subs: [
        Subcategory(
          id: 'k-frozen-all',
          name: 'فروزن',
          nameEn: 'Frozen',
          swatch: 6,
        ),
      ],
    ),
    Category(
      id: 'k-spiderman',
      name: 'سبايدر مان',
      nameEn: 'Spider-Man',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'k-spiderman-all',
          name: 'سبايدر مان',
          nameEn: 'Spider-Man',
          swatch: 7,
        ),
      ],
    ),
    Category(
      id: 'k-minecraft',
      name: 'ماين كرافت',
      nameEn: 'Minecraft',
      swatch: 3,
      subs: [
        Subcategory(
          id: 'k-minecraft-all',
          name: 'ماين كرافت',
          nameEn: 'Minecraft',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'k-sonic',
      name: 'سونيك وهوت ويلز',
      nameEn: 'Sonic & Hot Wheels',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'k-sonic-all',
          name: 'سونيك وهوت ويلز',
          nameEn: 'Sonic & Hot Wheels',
          swatch: 5,
        ),
      ],
    ),
  ];

  // ---------------------------------------------------------------- الرجال

  static const _men = <Category>[
    Category(
      id: 'm-bestsellers',
      name: 'الأكثر مبيعاً',
      nameEn: 'Best Sellers',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'm-bestsellers-all',
          name: 'الأكثر مبيعاً',
          nameEn: 'Best Sellers',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'm-office',
      name: 'قمصان',
      nameEn: 'Shirts',
      swatch: 3,
      subs: [
        Subcategory(
          id: 'm-office-shirts',
          name: 'قمصان',
          nameEn: 'Shirts',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'm-tshirts',
      name: 'تيشيرتات وبولو',
      nameEn: 'T-Shirts & Polos',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'm-tshirts-all',
          name: 'تيشيرتات',
          nameEn: 'T-Shirts',
          swatch: 7,
        ),
        Subcategory(
          id: 'm-polo-all',
          name: 'قمصان بولو',
          nameEn: 'Polo Shirts',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'm-trousers',
      name: 'بناطيل',
      nameEn: 'Trousers',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'm-trousers-all',
          name: 'بناطيل',
          nameEn: 'Trousers',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'm-denim',
      name: 'جينز وبناطيل رياضية',
      nameEn: 'Jeans & Joggers',
      swatch: 6,
      subs: [
        Subcategory(
          id: 'm-denim-jeans',
          name: 'جينز',
          nameEn: 'Jeans',
          swatch: 6,
        ),
        Subcategory(
          id: 'm-denim-joggers',
          name: 'بناطيل رياضية',
          nameEn: 'Joggers',
          swatch: 2,
        ),
      ],
    ),
    Category(
      id: 'm-sneakers',
      name: 'أحذية سنيكرز',
      nameEn: 'Sneakers',
      swatch: 0,
      subs: [
        Subcategory(
          id: 'm-sneakers-all',
          name: 'أحذية سنيكرز',
          nameEn: 'Sneakers',
          swatch: 0,
        ),
      ],
    ),
    Category(
      id: 'm-shoes',
      name: 'أحذية كاجوال',
      nameEn: 'Casual Shoes',
      swatch: 3,
      subs: [
        Subcategory(
          id: 'm-shoes-formal',
          name: 'أحذية كاجوال',
          nameEn: 'Casual Shoes',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'm-sandals',
      name: 'صنادل',
      nameEn: 'Sandals',
      swatch: 6,
      subs: [
        Subcategory(
          id: 'm-sandals-all',
          name: 'صنادل مريحة',
          nameEn: 'Sandals',
          swatch: 6,
        ),
      ],
    ),
    Category(
      id: 'm-watches',
      name: 'ساعات',
      nameEn: 'Watches',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'm-watches-all',
          name: 'ساعات',
          nameEn: 'Watches',
          swatch: 4,
        ),
        Subcategory(
          id: 'm-watches-work',
          name: 'ساعات كلاسيك',
          nameEn: 'Classic Watches',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'm-accessories',
      name: 'أحزمة ومحافظ',
      nameEn: 'Belts & Wallets',
      swatch: 1,
      subs: [
        Subcategory(
          id: 'm-acc-belts',
          name: 'أحزمة ومحافظ',
          nameEn: 'Belts & Wallets',
          swatch: 1,
        ),
      ],
    ),
    Category(
      id: 'm-fragrance',
      name: 'عطور رجالية',
      nameEn: 'Mens Fragrance',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'm-fragrance-all',
          name: 'عطور',
          nameEn: 'Fragrance',
          swatch: 7,
        ),
      ],
    ),
    Category(
      id: 'm-underwear',
      name: 'جوارب وملابس داخلية',
      nameEn: 'Socks & Innerwear',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'm-underwear-all',
          name: 'جوارب',
          nameEn: 'Socks',
          swatch: 2,
        ),
      ],
    ),
  ];

  // ---------------------------------------------------------------- الجمال

  static const _beauty = <Category>[
    Category(
      id: 'b-bestsellers',
      name: 'الأكثر مبيعاً',
      nameEn: 'Best Sellers',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'b-bestsellers-all',
          name: 'الأكثر مبيعاً',
          nameEn: 'Best Sellers',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'b-foundation',
      name: 'مكياج الوجه',
      nameEn: 'Face Makeup',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'b-foundation-all',
          name: 'كريمات الإخفاء والأساس',
          nameEn: 'Foundation & Concealer',
          swatch: 4,
        ),
      ],
    ),
    Category(
      id: 'b-mascara',
      name: 'ماسكارا',
      nameEn: 'Mascara',
      swatch: 0,
      subs: [
        Subcategory(
          id: 'b-mascara-all',
          name: 'ماسكارا',
          nameEn: 'Mascara',
          swatch: 0,
        ),
      ],
    ),
    Category(
      id: 'b-lips',
      name: 'أحمر شفاه',
      nameEn: 'Lipstick',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'b-lips-all',
          name: 'أحمر شفاه',
          nameEn: 'Lipstick',
          swatch: 7,
        ),
      ],
    ),
    Category(
      id: 'b-moisturiser',
      name: 'لوشن ومرطبات',
      nameEn: 'Lotions & Moisturisers',
      swatch: 6,
      subs: [
        Subcategory(
          id: 'b-moisturiser-all',
          name: 'لوشن جسم ويدين',
          nameEn: 'Body & Hand Lotion',
          swatch: 6,
        ),
      ],
    ),
    // Distinct from b-moisturiser, not a duplicate of it: that rule explicitly
    // excludes -hand-cream, and only one of these 31 products also appears
    // there. Face and serum creams on one side, body and hand care on the other.
    Category(
      id: 'b-bodycare',
      name: 'العناية بالجسم',
      nameEn: 'Body Care',
      swatch: 3,
      subs: [
        Subcategory(
          id: 'b-bodycare-all',
          name: 'العناية بالجسم',
          nameEn: 'Body Care',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'b-nails',
      name: 'أظافر',
      nameEn: 'Nails',
      swatch: 0,
      subs: [
        Subcategory(
          id: 'b-nails-all',
          name: 'أظافر',
          nameEn: 'Nails',
          swatch: 0,
        ),
      ],
    ),
    Category(
      id: 'b-cleanser',
      name: 'منظفات الوجه',
      nameEn: 'Face Cleansers',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'b-cleanser-all',
          name: 'منظفات الوجه',
          nameEn: 'Face Cleansers',
          swatch: 2,
        ),
      ],
    ),
    Category(
      id: 'b-sunscreen',
      name: 'واقي شمس',
      nameEn: 'Sunscreen',
      swatch: 1,
      subs: [
        Subcategory(
          id: 'b-sunscreen-all',
          name: 'واقي شمس',
          nameEn: 'Sunscreen',
          swatch: 1,
        ),
      ],
    ),
    Category(
      id: 'b-hairtools',
      name: 'أدوات الشعر',
      nameEn: 'Hair Tools',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'b-hairtools-all',
          name: 'أدوات للشعر',
          nameEn: 'Hair Tools',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'b-fragrance',
      name: 'عطور',
      nameEn: 'Fragrance',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'b-fragrance-all',
          name: 'عطور عربية',
          nameEn: 'Arabic Fragrance',
          swatch: 7,
        ),
      ],
    ),
    // Brands and trends customers search for by name.
    Category(
      id: 'b-cerave',
      name: 'سيرافي',
      nameEn: 'CeraVe',
      swatch: 3,
      subs: [
        Subcategory(
          id: 'b-cerave-all',
          name: 'سيرافي',
          nameEn: 'CeraVe',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'b-sheglam',
      name: 'شي جلام',
      nameEn: 'SHEGLAM',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'b-sheglam-all',
          name: 'شي جلام',
          nameEn: 'SHEGLAM',
          swatch: 4,
        ),
      ],
    ),
    Category(
      id: 'b-korean',
      name: 'سيرومات وعناية كورية',
      nameEn: 'K-Beauty & Serums',
      swatch: 6,
      subs: [
        Subcategory(
          id: 'b-korean-all',
          name: 'سيرومات للوجه',
          nameEn: 'Face Serums',
          swatch: 6,
        ),
      ],
    ),
    Category(
      id: 'b-summer',
      name: 'عطور مركزة',
      nameEn: 'Perfume Oils',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'b-summer-all',
          name: 'عطور مركزة',
          nameEn: 'Perfume Oils',
          swatch: 2,
        ),
      ],
    ),
  ];

  // ---------------------------------------------------------------- المنزل

  static const _home = <Category>[
    Category(
      id: 'h-bestsellers',
      name: 'الأكثر مبيعاً',
      nameEn: 'Best Sellers',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'h-bestsellers-all',
          name: 'الأكثر مبيعاً',
          nameEn: 'Best Sellers',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'h-drinkware',
      name: 'أكواب وزجاجات',
      nameEn: 'Mugs & Bottles',
      swatch: 6,
      subs: [
        Subcategory(
          id: 'h-drinkware-mugs',
          name: 'الأكواب والمجات',
          nameEn: 'Mugs',
          swatch: 6,
        ),
        Subcategory(
          id: 'h-drinkware-glasses',
          name: 'زجاجات',
          nameEn: 'Bottles & Glasses',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'h-coffee',
      name: 'أطقم الشاي والقهوة',
      nameEn: 'Tea & Coffee Sets',
      swatch: 5,
      subs: [
        Subcategory(
          id: 'h-coffee-all',
          name: 'أطقم الشاي والقهوة',
          nameEn: 'Tea & Coffee Sets',
          swatch: 5,
        ),
      ],
    ),
    Category(
      id: 'h-cookware',
      name: 'قدور وقلايات',
      nameEn: 'Cookware',
      swatch: 0,
      subs: [
        Subcategory(
          id: 'h-cookware-all',
          name: 'قدور وقلايات',
          nameEn: 'Pots & Pans',
          swatch: 0,
        ),
      ],
    ),
    Category(
      id: 'h-serving',
      name: 'أوعية التقديم',
      nameEn: 'Serveware',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'h-serving-all',
          name: 'الأوعية',
          nameEn: 'Serving Bowls',
          swatch: 4,
        ),
      ],
    ),
    Category(
      id: 'h-cleaning',
      name: 'الغسيل والتنظيف',
      nameEn: 'Laundry & Cleaning',
      swatch: 2,
      subs: [
        Subcategory(
          id: 'h-cleaning-all',
          name: 'سلال الغسيل',
          nameEn: 'Laundry Baskets',
          swatch: 2,
        ),
      ],
    ),
    Category(
      id: 'h-storage',
      name: 'تنظيم وترتيب',
      nameEn: 'Storage & Organising',
      swatch: 1,
      subs: [
        Subcategory(
          id: 'h-storage-all',
          name: 'تنظيم الحمام',
          nameEn: 'Bathroom Storage',
          swatch: 1,
        ),
      ],
    ),
    Category(
      id: 'h-textiles',
      name: 'مناشف ووسائد',
      nameEn: 'Towels & Cushions',
      swatch: 7,
      subs: [
        Subcategory(
          id: 'h-textiles-towels',
          name: 'المناشف',
          nameEn: 'Towels',
          swatch: 7,
        ),
        Subcategory(
          id: 'h-textiles-cushions',
          name: 'وسائد مزخرفة',
          nameEn: 'Cushions',
          swatch: 3,
        ),
      ],
    ),
    Category(
      id: 'h-gifts',
      name: 'شموع وهدايا',
      nameEn: 'Candles & Gifts',
      swatch: 4,
      subs: [
        Subcategory(
          id: 'h-gifts-all',
          name: 'شموع',
          nameEn: 'Candles',
          swatch: 4,
        ),
      ],
    ),
  ];
}
