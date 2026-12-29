// Einzige Quelle aller Zahlen dieses Beitrags (deutsch und englisch).
// Erzeugt in einem einzigen Lauf aus dem High-Elo-Datensatz auf GCS
// (v12b-Rohdaten und Account-Sidecar, nur 6v6-Ranked-Matches mit Rangschnitt ab
// Phantom 3, Auswertungsfenster ab 27. Oktober 2026 00:00 deutscher Zeit, also
// 26. Oktober 23:00 UTC, bis 25. Dezember 2026; first_day/last_day sind UTC-Tage).
// Prozentwerte in Prozent, ci = 95-%-Intervall [von, bis].
// stufe ist der Schlüssel in die Beschriftungen in post.js.
export const DATEN = {
  "fakten": {
    "matches_all": 182002,
    "accounts_all": 36324,
    "matches_eval": 111166,
    "player_matches_eval": 1333992,
    "accounts_eval": 33522,
    "player_matches_veteran": 1090663,
    "accounts_veteran": 22662,
    "no_sidecar": 0,
    "team0_wr": 50.27,
    "first_day": "2026-10-26",
    "last_day": "2026-12-25",
    "fe_rows": 1224977,
    "fe_accounts": 14698
  },
  "frequenz_veteranen": [
    {
      "stufe": 1,
      "n": 33374,
      "accounts": 9057,
      "wins": 16914,
      "wr20": 49.829,
      "rang": 50.013,
      "wr": 50.68,
      "ci": [
        50.14,
        51.22
      ]
    },
    {
      "stufe": 2,
      "n": 56313,
      "accounts": 8960,
      "wins": 28287,
      "wr20": 50.248,
      "rang": 51.305,
      "wr": 50.23,
      "ci": [
        49.82,
        50.64
      ]
    },
    {
      "stufe": 3,
      "n": 60026,
      "accounts": 8046,
      "wins": 30111,
      "wr20": 50.871,
      "rang": 52.319,
      "wr": 50.16,
      "ci": [
        49.76,
        50.56
      ]
    },
    {
      "stufe": 4,
      "n": 75657,
      "accounts": 7915,
      "wins": 38297,
      "wr20": 50.971,
      "rang": 53.123,
      "wr": 50.62,
      "ci": [
        50.26,
        50.98
      ]
    },
    {
      "stufe": 5,
      "n": 176474,
      "accounts": 8903,
      "wins": 88264,
      "wr20": 50.632,
      "rang": 54.204,
      "wr": 50.02,
      "ci": [
        49.78,
        50.25
      ]
    },
    {
      "stufe": 6,
      "n": 351960,
      "accounts": 7825,
      "wins": 174556,
      "wr20": 49.98,
      "rang": 55.657,
      "wr": 49.6,
      "ci": [
        49.43,
        49.76
      ]
    },
    {
      "stufe": 7,
      "n": 245998,
      "accounts": 3361,
      "wins": 121773,
      "wr20": 49.505,
      "rang": 57.153,
      "wr": 49.5,
      "ci": [
        49.3,
        49.7
      ]
    },
    {
      "stufe": 8,
      "n": 86035,
      "accounts": 776,
      "wins": 42459,
      "wr20": 49.123,
      "rang": 58.04,
      "wr": 49.35,
      "ci": [
        49.02,
        49.68
      ]
    }
  ],
  "frequenz_ascendant": [
    {
      "stufe": 1,
      "n": 2293,
      "accounts": 691,
      "wins": 1197,
      "wr20": 58.678,
      "rang": 56.417,
      "wr": 52.2,
      "ci": [
        50.16,
        54.24
      ]
    },
    {
      "stufe": 2,
      "n": 6313,
      "accounts": 1252,
      "wins": 3382,
      "wr20": 58.428,
      "rang": 56.555,
      "wr": 53.57,
      "ci": [
        52.34,
        54.8
      ]
    },
    {
      "stufe": 3,
      "n": 10613,
      "accounts": 1819,
      "wins": 5634,
      "wr20": 58.581,
      "rang": 56.703,
      "wr": 53.09,
      "ci": [
        52.14,
        54.03
      ]
    },
    {
      "stufe": 4,
      "n": 19078,
      "accounts": 2583,
      "wins": 10168,
      "wr20": 58.197,
      "rang": 56.946,
      "wr": 53.3,
      "ci": [
        52.59,
        54.0
      ]
    },
    {
      "stufe": 5,
      "n": 68118,
      "accounts": 4524,
      "wins": 35055,
      "wr20": 56.2,
      "rang": 57.284,
      "wr": 51.46,
      "ci": [
        51.09,
        51.84
      ]
    },
    {
      "stufe": 6,
      "n": 200829,
      "accounts": 5675,
      "wins": 100694,
      "wr20": 53.285,
      "rang": 57.889,
      "wr": 50.14,
      "ci": [
        49.92,
        50.36
      ]
    },
    {
      "stufe": 7,
      "n": 177366,
      "accounts": 2882,
      "wins": 87966,
      "wr20": 51.536,
      "rang": 58.729,
      "wr": 49.6,
      "ci": [
        49.36,
        49.83
      ]
    },
    {
      "stufe": 8,
      "n": 68491,
      "accounts": 730,
      "wins": 33939,
      "wr20": 50.527,
      "rang": 59.283,
      "wr": 49.55,
      "ci": [
        49.18,
        49.93
      ]
    }
  ],
  "routine": [
    {
      "stufe": 1,
      "n": 5471,
      "accounts": 790,
      "wins": 2689,
      "spiele30": 35.746,
      "tage": 19.108,
      "wr": 49.15,
      "ci": [
        47.83,
        50.47
      ]
    },
    {
      "stufe": 2,
      "n": 57329,
      "accounts": 5273,
      "wins": 28301,
      "spiele30": 31.992,
      "tage": 13.819,
      "wr": 49.37,
      "ci": [
        48.96,
        49.78
      ]
    },
    {
      "stufe": 3,
      "n": 69716,
      "accounts": 6799,
      "wins": 35403,
      "spiele30": 28.876,
      "tage": 9.182,
      "wr": 50.78,
      "ci": [
        50.41,
        51.15
      ]
    },
    {
      "stufe": 4,
      "n": 17880,
      "accounts": 2162,
      "wins": 9333,
      "spiele30": 26.696,
      "tage": 5.037,
      "wr": 52.2,
      "ci": [
        51.47,
        52.93
      ]
    }
  ],
  "ein_spiel_tage": [
    {
      "stufe": 1,
      "n": 117472,
      "wins": 58252,
      "wr": 49.59,
      "ci": [
        49.3,
        49.87
      ]
    },
    {
      "stufe": 2,
      "n": 256732,
      "wins": 128404,
      "wr": 50.01,
      "ci": [
        49.82,
        50.21
      ]
    }
  ],
  "stopp_nach_spiel1": [
    {
      "gewonnen": 0,
      "n": 187548,
      "stopp": 31.58
    },
    {
      "gewonnen": 1,
      "n": 186656,
      "stopp": 31.21
    }
  ],
  "fe_woche": [
    {
      "stufe": 0,
      "n": 21851,
      "delta": 1.63,
      "ci": [
        0.98,
        2.29
      ]
    },
    {
      "stufe": 1,
      "n": 80514,
      "delta": 1.18,
      "ci": [
        0.84,
        1.52
      ]
    },
    {
      "stufe": 2,
      "n": 152818,
      "delta": 0.67,
      "ci": [
        0.42,
        0.92
      ]
    },
    {
      "stufe": 3,
      "n": 239023,
      "delta": -0.03,
      "ci": [
        -0.23,
        0.17
      ]
    },
    {
      "stufe": 4,
      "n": 323893,
      "delta": -0.28,
      "ci": [
        -0.45,
        -0.1
      ]
    },
    {
      "stufe": 5,
      "n": 253494,
      "delta": -0.33,
      "ci": [
        -0.53,
        -0.14
      ]
    },
    {
      "stufe": 6,
      "n": 153384,
      "delta": -0.34,
      "ci": [
        -0.59,
        -0.09
      ]
    }
  ],
  "fe_session": [
    {
      "stufe": 1,
      "n": 347385,
      "delta": 0.4,
      "ci": [
        0.23,
        0.56
      ]
    },
    {
      "stufe": 2,
      "n": 241150,
      "delta": 0.15,
      "ci": [
        -0.05,
        0.34
      ]
    },
    {
      "stufe": 3,
      "n": 169960,
      "delta": -0.2,
      "ci": [
        -0.44,
        0.04
      ]
    },
    {
      "stufe": 4,
      "n": 122090,
      "delta": -0.32,
      "ci": [
        -0.6,
        -0.04
      ]
    },
    {
      "stufe": 5,
      "n": 88891,
      "delta": 0.34,
      "ci": [
        0.01,
        0.67
      ]
    },
    {
      "stufe": 6,
      "n": 114709,
      "delta": -0.2,
      "ci": [
        -0.48,
        0.09
      ]
    },
    {
      "stufe": 7,
      "n": 84774,
      "delta": -0.82,
      "ci": [
        -1.16,
        -0.49
      ]
    },
    {
      "stufe": 8,
      "n": 56018,
      "delta": -0.68,
      "ci": [
        -1.09,
        -0.27
      ]
    }
  ],
  "fe_pause": [
    {
      "stufe": 0,
      "n": 679903,
      "delta": -0.3,
      "ci": [
        -0.42,
        -0.19
      ]
    },
    {
      "stufe": 1,
      "n": 141441,
      "delta": 0.52,
      "ci": [
        0.26,
        0.78
      ]
    },
    {
      "stufe": 2,
      "n": 122511,
      "delta": 0.14,
      "ci": [
        -0.14,
        0.42
      ]
    },
    {
      "stufe": 3,
      "n": 147115,
      "delta": 0.06,
      "ci": [
        -0.19,
        0.31
      ]
    },
    {
      "stufe": 4,
      "n": 83659,
      "delta": 0.57,
      "ci": [
        0.23,
        0.9
      ]
    },
    {
      "stufe": 5,
      "n": 28692,
      "delta": 0.85,
      "ci": [
        0.28,
        1.42
      ]
    },
    {
      "stufe": 6,
      "n": 13634,
      "delta": 1.26,
      "ci": [
        0.43,
        2.09
      ]
    },
    {
      "stufe": 7,
      "n": 5554,
      "delta": 0.07,
      "ci": [
        -1.23,
        1.37
      ]
    }
  ],
  "fe_held": [
    {
      "stufe": 0,
      "n": 60673,
      "delta": -2.01,
      "ci": [
        -2.41,
        -1.62
      ]
    },
    {
      "stufe": 1,
      "n": 188310,
      "delta": -1.3,
      "ci": [
        -1.52,
        -1.08
      ]
    },
    {
      "stufe": 2,
      "n": 279654,
      "delta": -0.55,
      "ci": [
        -0.73,
        -0.36
      ]
    },
    {
      "stufe": 3,
      "n": 327334,
      "delta": 0.17,
      "ci": [
        0.0,
        0.34
      ]
    },
    {
      "stufe": 4,
      "n": 249077,
      "delta": 1.0,
      "ci": [
        0.81,
        1.2
      ]
    },
    {
      "stufe": 5,
      "n": 119929,
      "delta": 1.78,
      "ci": [
        1.5,
        2.07
      ]
    }
  ],
  "tilt": [
    {
      "stufe": -3,
      "n": 106180,
      "wr": 49.2,
      "basis": 49.65,
      "delta": -0.45,
      "ci": [
        -0.75,
        -0.14
      ]
    },
    {
      "stufe": -2,
      "n": 108041,
      "wr": 49.51,
      "basis": 50.31,
      "delta": -0.8,
      "ci": [
        -1.1,
        -0.5
      ]
    },
    {
      "stufe": -1,
      "n": 220750,
      "wr": 49.79,
      "basis": 50.52,
      "delta": -0.73,
      "ci": [
        -0.94,
        -0.52
      ]
    },
    {
      "stufe": 1,
      "n": 213542,
      "wr": 50.35,
      "basis": 50.17,
      "delta": 0.18,
      "ci": [
        -0.03,
        0.39
      ]
    },
    {
      "stufe": 2,
      "n": 105854,
      "wr": 50.66,
      "basis": 50.28,
      "delta": 0.38,
      "ci": [
        0.08,
        0.69
      ]
    },
    {
      "stufe": 3,
      "n": 108014,
      "wr": 51.43,
      "basis": 51.07,
      "delta": 0.36,
      "ci": [
        0.06,
        0.66
      ]
    }
  ],
  "held_spiele": [
    {
      "stufe": 0,
      "n": 95395,
      "wins": 45555,
      "wr": 47.75,
      "ci": [
        47.44,
        48.07
      ]
    },
    {
      "stufe": 1,
      "n": 233050,
      "wins": 113449,
      "wr": 48.68,
      "ci": [
        48.48,
        48.88
      ]
    },
    {
      "stufe": 2,
      "n": 300834,
      "wins": 149532,
      "wr": 49.71,
      "ci": [
        49.53,
        49.88
      ]
    },
    {
      "stufe": 3,
      "n": 333840,
      "wins": 168696,
      "wr": 50.53,
      "ci": [
        50.36,
        50.7
      ]
    },
    {
      "stufe": 4,
      "n": 250828,
      "wins": 128047,
      "wr": 51.05,
      "ci": [
        50.85,
        51.25
      ]
    },
    {
      "stufe": 5,
      "n": 105580,
      "wins": 54225,
      "wr": 51.36,
      "ci": [
        51.06,
        51.66
      ]
    },
    {
      "stufe": 6,
      "n": 14465,
      "wins": 7492,
      "wr": 51.79,
      "ci": [
        50.98,
        52.61
      ]
    }
  ],
  "held_anteil": [
    {
      "stufe": 0,
      "n": 224038,
      "wins": 104931,
      "wr": 46.84,
      "ci": [
        46.63,
        47.04
      ]
    },
    {
      "stufe": 1,
      "n": 272648,
      "wins": 133279,
      "wr": 48.88,
      "ci": [
        48.7,
        49.07
      ]
    },
    {
      "stufe": 2,
      "n": 240301,
      "wins": 120983,
      "wr": 50.35,
      "ci": [
        50.15,
        50.55
      ]
    },
    {
      "stufe": 3,
      "n": 222561,
      "wins": 114664,
      "wr": 51.52,
      "ci": [
        51.31,
        51.73
      ]
    },
    {
      "stufe": 4,
      "n": 142079,
      "wins": 73667,
      "wr": 51.85,
      "ci": [
        51.59,
        52.11
      ]
    },
    {
      "stufe": 5,
      "n": 58239,
      "wins": 30058,
      "wr": 51.61,
      "ci": [
        51.21,
        52.02
      ]
    }
  ],
  "team": [
    {
      "merkmal": "gruppe",
      "n": 44556,
      "wr": 51.64,
      "ci": [
        51.18,
        52.1
      ],
      "n_gleich": 35348,
      "wr_gleich": 51.45,
      "ci_gleich": [
        50.93,
        51.97
      ]
    },
    {
      "merkmal": "woche",
      "n": 21283,
      "wr": 51.0,
      "ci": [
        50.33,
        51.67
      ],
      "n_gleich": 15639,
      "wr_gleich": 51.12,
      "ci_gleich": [
        50.33,
        51.9
      ]
    },
    {
      "merkmal": "tag",
      "n": 41816,
      "wr": 50.9,
      "ci": [
        50.42,
        51.38
      ],
      "n_gleich": 32769,
      "wr_gleich": 51.24,
      "ci_gleich": [
        50.7,
        51.78
      ]
    },
    {
      "merkmal": "pause7",
      "n": 19662,
      "wr": 50.13,
      "ci": [
        49.43,
        50.83
      ],
      "n_gleich": 14752,
      "wr_gleich": 49.93,
      "ci_gleich": [
        49.13,
        50.74
      ]
    },
    {
      "merkmal": "grinder",
      "n": 31788,
      "wr": 48.94,
      "ci": [
        48.39,
        49.49
      ],
      "n_gleich": 24172,
      "wr_gleich": 48.9,
      "ci_gleich": [
        48.27,
        49.53
      ]
    },
    {
      "merkmal": "marathon",
      "n": 40490,
      "wr": 48.96,
      "ci": [
        48.47,
        49.44
      ],
      "n_gleich": 32617,
      "wr_gleich": 48.98,
      "ci_gleich": [
        48.44,
        49.52
      ]
    },
    {
      "merkmal": "tilt3",
      "n": 51731,
      "wr": 48.58,
      "ci": [
        48.15,
        49.01
      ],
      "n_gleich": 41252,
      "wr_gleich": 48.62,
      "ci_gleich": [
        48.14,
        49.11
      ]
    },
    {
      "merkmal": "erstes",
      "n": 40345,
      "wr": 46.41,
      "ci": [
        45.92,
        46.89
      ],
      "n_gleich": 31346,
      "wr_gleich": 46.31,
      "ci_gleich": [
        45.76,
        46.86
      ]
    },
    {
      "merkmal": "fremd",
      "n": 48793,
      "wr": 44.16,
      "ci": [
        43.72,
        44.6
      ],
      "n_gleich": 38670,
      "wr_gleich": 44.07,
      "ci_gleich": [
        43.58,
        44.57
      ]
    }
  ]
}
