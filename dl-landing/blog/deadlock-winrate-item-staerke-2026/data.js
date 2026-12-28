export const FACTS = {
  "leak_v1_auc": {
    "value": 0.98992,
    "n": 5902035
  },
  "leak_v11_auc": {
    "value": 0.73145,
    "n": 2177188
  },
  "broken_338": {
    "value": 338.78624,
    "n": 31,
    "interval": [
      309.4354,
      368.1371
    ]
  },
  "broken_165": {
    "value": 165.38,
    "n": 32,
    "interval": [
      133.72,
      197.05
    ]
  },
  "corpus_train_matches": {
    "value": 152641,
    "n": 152641
  },
  "corpus_train_decisions": {
    "value": 43606652,
    "n": 152641
  },
  "corpus_validation_matches": {
    "value": 23398,
    "n": 23398
  },
  "corpus_test_matches": {
    "value": 8447,
    "n": 8447
  },
  "corpus_recent_share": {
    "value": 98.35234,
    "n": 152641
  },
  "gate_parity_test": {
    "value": 0.97902,
    "n": 157
  },
  "gate_pre_z_test": {
    "value": 1.35266,
    "n": 157
  },
  "gate_pre_b_test": {
    "value": 0.77823,
    "n": 157
  },
  "gate_cov_test": {
    "value": 84.71338,
    "n": 157
  },
  "gate_se": {
    "value": 0.18787,
    "n": 173
  },
  "gate_account": {
    "value": 2.0251,
    "n": 157
  },
  "cells_pre": {
    "value": 24,
    "n": 157
  },
  "cells_acc": {
    "value": 49,
    "n": 157
  },
  "rep_v20_global_sign": {
    "value": 66.66667,
    "n": 156,
    "interval": [
      58.9,
      73.6
    ]
  },
  "rep_v20_global_strong": {
    "value": "47 of 57",
    "n": 57,
    "interval": [
      70.6,
      90.2
    ]
  },
  "rep_v20_hero_minus_global_sign": {
    "value": 52.53444,
    "n": 3847
  },
  "rep_expected_all": {
    "value": 72.84168,
    "n": 156
  },
  "nova_v20_test": {
    "value": -4.17566,
    "n": 454,
    "interval": [
      -8.8199,
      0.4686
    ]
  },
  "nova_v20_train": {
    "value": 2.17213,
    "n": 12786,
    "interval": [
      1.1597,
      3.1845
    ]
  },
  "emblem_test": {
    "value": 1.59362,
    "n": 16130,
    "interval": [
      0.7519,
      2.4353
    ]
  },
  "beta_v1": {
    "value": 8,
    "n": 6441931
  },
  "beta_v11": {
    "value": 4,
    "n": 6442194
  },
  "beta_v12": {
    "value": 12,
    "n": 6442194
  },
  "beta_v13": {
    "value": 0,
    "n": 6442194
  },
  "beta_v20_top1": {
    "value": "55.48 to 55.26",
    "n": 6442194
  },
  "progress_ga_lin": {
    "value": 1.64599,
    "n": 157
  },
  "progress_v20": {
    "value": 0.77823,
    "n": 157
  },
  "v21_best": {
    "value": 18.6,
    "n": 8678043
  },
  "v21_neural": {
    "value": "0.71 to 1.86",
    "n": 8678043
  },
  "goose_share": {
    "value": 74.2,
    "n": 157
  },
  "gate_without_goose": {
    "value": 1.34958,
    "n": 156
  },
  "gate_effect_without_goose": {
    "value": 0.6631,
    "n": 156
  }
}

export const LIMITS = {
  "parity_low": 0.9,
  "parity_high": 1.1,
  "pre_z": 1.15,
  "pre_b": 0.767,
  "cov": 91.5,
  "se": 0.226,
  "chance_cells": 8,
  "counter_sum": 276.7,
  "emblem_train": 1.31,
  "emblem_heroes": 35,
  "emblem_heroes_all": 44,
  "v21_target": 50,
  "v21_neural_target": 0.65,
  "bias_limit": 0.0188,
  "features": 55
}

export const CHARTS = {
  "price": [
    {
      "price": 800,
      "items": 23,
      "raw_gap": -0.87
    },
    {
      "price": 1600,
      "items": 43,
      "raw_gap": -0.11
    },
    {
      "price": 3200,
      "items": 46,
      "raw_gap": -0.68
    },
    {
      "price": 6400,
      "items": 44,
      "raw_gap": 4.99
    }
  ],
  "priceHistory": [
    {
      "price": 800,
      "items": 23,
      "raw_gap": -1.03
    },
    {
      "price": 1600,
      "items": 43,
      "raw_gap": -0.09
    },
    {
      "price": 3200,
      "items": 46,
      "raw_gap": -0.76
    },
    {
      "price": 6400,
      "items": 44,
      "raw_gap": 4.94
    }
  ],
  "priceAllRanks": [
    {
      "price": 800,
      "items": 23,
      "raw_gap": -1.28
    },
    {
      "price": 1600,
      "items": 43,
      "raw_gap": -1.05
    },
    {
      "price": 3200,
      "items": 46,
      "raw_gap": -1.67
    },
    {
      "price": 6400,
      "items": 44,
      "raw_gap": 3.23
    }
  ],
  "examples": [
    {
      "item": "Frenzy",
      "price": 6400,
      "buys": 9269,
      "win_rate": 64.41,
      "raw_gap": 12.43,
      "same_price": 8.32
    },
    {
      "item": "Lucky Shot",
      "price": 6400,
      "buys": 46481,
      "win_rate": 62.98,
      "raw_gap": 11.1,
      "same_price": 7.11
    },
    {
      "item": "Diviner's Kevlar",
      "price": 6400,
      "buys": 32352,
      "win_rate": 61.78,
      "raw_gap": 9.86,
      "same_price": 5.77
    },
    {
      "item": "Colossus",
      "price": 6400,
      "buys": 22000,
      "win_rate": 61.7,
      "raw_gap": 9.82,
      "same_price": 5.69
    },
    {
      "item": "Silencer",
      "price": 6400,
      "buys": 71018,
      "win_rate": 61.13,
      "raw_gap": 9.27,
      "same_price": 5.28
    },
    {
      "item": "Spellslinger",
      "price": 6400,
      "buys": 32671,
      "win_rate": 61.15,
      "raw_gap": 9.21,
      "same_price": 5.12
    },
    {
      "item": "Ethereal Shift",
      "price": 6400,
      "buys": 32026,
      "win_rate": 60.88,
      "raw_gap": 9,
      "same_price": 4.9
    },
    {
      "item": "Glass Cannon",
      "price": 6400,
      "buys": 17862,
      "win_rate": 60.84,
      "raw_gap": 8.89,
      "same_price": 4.78
    },
    {
      "item": "Sharpshooter",
      "price": 3200,
      "buys": 105906,
      "win_rate": 47.56,
      "raw_gap": -3.3,
      "same_price": -2.76
    },
    {
      "item": "Decay",
      "price": 3200,
      "buys": 34554,
      "win_rate": 47.25,
      "raw_gap": -3.53,
      "same_price": -2.94
    },
    {
      "item": "Rusted Barrel",
      "price": 800,
      "buys": 45804,
      "win_rate": 46.74,
      "raw_gap": -3.75,
      "same_price": -3.16
    },
    {
      "item": "Return Fire",
      "price": 1600,
      "buys": 23496,
      "win_rate": 46,
      "raw_gap": -4.51,
      "same_price": -4.24
    },
    {
      "item": "Disarming Hex",
      "price": 3200,
      "buys": 29207,
      "win_rate": 42.7,
      "raw_gap": -8.1,
      "same_price": -7.53
    },
    {
      "item": "Metal Skin",
      "price": 3200,
      "buys": 58117,
      "win_rate": 42.46,
      "raw_gap": -8.37,
      "same_price": -7.83
    }
  ],
  "agreement": [
    {
      "group": "strong items",
      "n": 57,
      "observed": 82.5
    },
    {
      "group": "all items",
      "n": 156,
      "observed": 66.7
    },
    {
      "group": "hero-item cells",
      "n": 3847,
      "observed": 62.4
    },
    {
      "group": "hero-specific part only",
      "n": 3847,
      "observed": 52.5
    }
  ],
  "nova": [
    {
      "version": "v1",
      "period": "training",
      "value": 1,
      "low": 0.93,
      "high": 1.06,
      "buys": 429103
    },
    {
      "version": "v1.1",
      "period": "training",
      "value": 3.36,
      "low": 2.48,
      "high": 4.24,
      "buys": 12786
    },
    {
      "version": "v1.2",
      "period": "training",
      "value": 1.38,
      "low": 0.33,
      "high": 2.42,
      "buys": 12786
    },
    {
      "version": "v1.3",
      "period": "training",
      "value": 1.38,
      "low": 0.33,
      "high": 2.42,
      "buys": 12786
    },
    {
      "version": "v1.4",
      "period": "training",
      "value": 1.38,
      "low": 0.33,
      "high": 2.42,
      "buys": 12786
    },
    {
      "version": "v2.0",
      "period": "training",
      "value": 2.17,
      "low": 1.16,
      "high": 3.18,
      "buys": 12786
    },
    {
      "version": "v1.1 all ranks",
      "period": "training",
      "value": 1.2,
      "low": 0.9,
      "high": 1.5,
      "buys": 111967
    },
    {
      "version": "v1.3 all ranks",
      "period": "training",
      "value": 0.51,
      "low": 0.19,
      "high": 0.83,
      "buys": 111967
    },
    {
      "version": "v1.4",
      "period": "later matches",
      "value": -4.74,
      "low": -9.38,
      "high": -0.09,
      "buys": 454
    },
    {
      "version": "v2.0",
      "period": "later matches",
      "value": -4.18,
      "low": -8.82,
      "high": 0.47,
      "buys": 454
    }
  ],
  "placebo": [
    {
      "probe": "odd or even match number",
      "z_spread": 0.979
    },
    {
      "probe": "soul trend before purchase",
      "z_spread": 1.353
    },
    {
      "probe": "account already known",
      "z_spread": 2.025
    }
  ],
  "bias": [
    {
      "channel": "kills in the last minute",
      "upper_limit": 0.0306,
      "allowed": 0.0188
    },
    {
      "channel": "soul lead",
      "upper_limit": 0.0427,
      "allowed": 0.0188
    },
    {
      "channel": "soul trend",
      "upper_limit": 0.0172,
      "allowed": 0.0188
    },
    {
      "channel": "account already known",
      "upper_limit": 0.0191,
      "allowed": 0.0188
    }
  ]
}
