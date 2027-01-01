{
  "format": "teslaterm-flux-show",
  "midiFiles": {
    "Thunderstorm - Beethoven 5.mid": "TVRoZAAAAAYAAAABAeBNVHJrAAACkwD/UQMHoSAAsGUAALBkAACwBgwA4ABAAZBDZIEDgEMADOAAQAGQQ2SBA4BDAAzgAEABkENkgQOAQwAM4ABAAZA/ZIgTgD8AgXzgAEABkEFkgQOAQQAM4ABAAZBBZIEDgEEADOAAQAGQQWSBA4BBAAzgAEABkD5kijOAPgCCXOAAQAGQQ2SBA4BDAAzgAEABkENkgQOAQwAM4ABAAZBDZIEDgEMADOAAQAGQP2SBA4A/AAzgAEABkERkgQOARAAM4ABAAZBEZIEDgEQADOAAQAGQRGSBA4BEAAzgAEABkENkgQOAQwAM4ABAAZBLZIEDgEsADOAAQAGQS2SBA4BLAAzgAEABkEtkgQOASwAM4ABAAZBIZIUTgEgAgRzgAEABkENkgQOAQwAM4ABAAZBDZIEDgEMADOAAQAGQQ2SBA4BDAAzgAEABkD5kgQOAPgAM4ABAAZBEZIEDgEQADOAAQAGQRGSBA4BEAAzgAEABkERkgQOARAAM4ABAAZBDZIEDgEMADOAAQAGQTWSBA4BNAAzgAEABkE1kgQOATQAM4ABAAZBNZIEDgE0ADOAAQAGQSmSFE4BKAIEc4ABAAZBPZIEDgE8ADOAAQAGQT2SBA4BPAAzgAEABkE1kgQOATQAM4ABAAZBLZIEDgEsADOAAQAGQT2SBA4BPAAzgAEABkE9kgQOATwAM4ABAAZBNZIEDgE0ADOAAQAGQS2SBA4BLAAzgAEABkE9kgQOATwAM4ABAAZBPZIEDgE8ADOAAQAGQTWSBA4BNAAzgAEABkEtkhlOASwBs4ABAAZBDZIEDgEMADOAAQAGQQ2SBA4BDAAzgAEABkENkgQOAQwAM4ABAAZA8ZIhzgDwAFuAAQAmwBgIA/y8A",
    "Thunderstorm - Beethoven 5 - Band.mid": "TVRoZAAAAAYAAQACAeBNVHJrAAAAeQD/AwRCYXNzAMAhAP9RAwehIAGQJ0aIRoAnADqQJ0aIRoAnADqQJkaIRoAmADqQJ0aIRoAnADqQLEaIRoAsADqQJEaIRoAkADqQKUaIRoApADqQJkaIRoAmADqQJ0aIRoAnADqQJ0aIRoAnADqQJEaIRoAkAAD/LwBNVHJrAAABJAD/AwZHZWlnZW4AwTABkTMtAJE3LQCROi2IaYEzAACBNwAAgToAF5EzLQCRNy0AkTotiGmBMwAAgTcAAIE6ABeRMi0AkTYtAJE5LYhpgTIAAIE2AACBOQAXkTMtAJE3LQCROi2IaYEzAACBNwAAgToAF5E4LQCRPC0AkT8tiGmBOAAAgTwAAIE/ABeRMC0AkTQtAJE3LYhpgTAAAIE0AACBNwAXkTUtAJE4LQCRPC2IaYE1AACBOAAAgTwAF5EyLQCRNS0AkTktiGmBMgAAgTUAAIE5ABeRMy0AkTctAJE6LYhpgTMAAIE3AACBOgAXkTMtAJE3LQCROi2IaYEzAACBNwAAgToAF5EwLQCRNC0AkTctiGmBMAAAgTQAAIE3AAD/LwA="
  },
  "version": 1,
  "show": {
    "version": 1,
    "id": "thunderstorm",
    "name": "Thunderstorm",
    "tracks": [
      {
        "id": "track-1",
        "power": 1,
        "blocks": [
          {
            "type": "normal",
            "id": "b1",
            "start": 0,
            "duration": 6,
            "volume": 1,
            "ontime": 20,
            "bps": 20,
            "burstOn": 60,
            "burstOff": 1400
          },
          {
            "type": "normal",
            "id": "b2",
            "start": 6,
            "duration": 9,
            "volume": 1,
            "ontime": 25,
            "bps": 500,
            "burstOn": 12,
            "burstOff": 500,
            "curves": {
              "ontime": [
                {
                  "time": 0,
                  "value": 12
                },
                {
                  "time": 9,
                  "value": 25
                }
              ],
              "bps": [
                {
                  "time": 0,
                  "value": 60
                },
                {
                  "time": 9,
                  "value": 500
                }
              ],
              "burstOff": [
                {
                  "time": 0,
                  "value": 500
                },
                {
                  "time": 9,
                  "value": 25
                }
              ]
            }
          },
          {
            "type": "normal",
            "id": "b3",
            "start": 15,
            "duration": 2.5,
            "volume": 1,
            "ontime": 60,
            "bps": 180,
            "burstOn": 200,
            "burstOff": 180,
            "curves": {
              "ontime": [
                {
                  "time": 0,
                  "value": 60
                },
                {
                  "time": 2.5,
                  "value": 10
                }
              ],
              "bps": [
                {
                  "time": 0,
                  "value": 180
                },
                {
                  "time": 2.5,
                  "value": 25
                }
              ],
              "burstOn": [
                {
                  "time": 0,
                  "value": 200
                },
                {
                  "time": 2.5,
                  "value": 25
                }
              ],
              "burstOff": [
                {
                  "time": 0,
                  "value": 20
                },
                {
                  "time": 2.5,
                  "value": 180
                }
              ]
            }
          },
          {
            "type": "midi",
            "id": "b4",
            "start": 18.5,
            "duration": 13.35,
            "offset": 0,
            "fileDuration": 13.35,
            "filename": "Thunderstorm - Beethoven 5.mid",
            "ontime": 48,
            "volume": 1
          },
          {
            "type": "normal",
            "id": "b5",
            "start": 31.95,
            "duration": 3,
            "volume": 1,
            "ontime": 65,
            "bps": 180,
            "burstOn": 200,
            "burstOff": 180,
            "curves": {
              "ontime": [
                {
                  "time": 0,
                  "value": 65
                },
                {
                  "time": 3,
                  "value": 10
                }
              ],
              "bps": [
                {
                  "time": 0,
                  "value": 180
                },
                {
                  "time": 3,
                  "value": 25
                }
              ],
              "burstOn": [
                {
                  "time": 0,
                  "value": 200
                },
                {
                  "time": 3,
                  "value": 25
                }
              ],
              "burstOff": [
                {
                  "time": 0,
                  "value": 20
                },
                {
                  "time": 3,
                  "value": 180
                }
              ]
            }
          },
          {
            "type": "normal",
            "id": "b6",
            "start": 34.95,
            "duration": 7,
            "volume": 1,
            "ontime": 28,
            "bps": 500,
            "burstOn": 12,
            "burstOff": 300,
            "curves": {
              "ontime": [
                {
                  "time": 0,
                  "value": 28
                },
                {
                  "time": 7,
                  "value": 15
                }
              ],
              "bps": [
                {
                  "time": 0,
                  "value": 500
                },
                {
                  "time": 7,
                  "value": 120
                }
              ],
              "burstOff": [
                {
                  "time": 0,
                  "value": 25
                },
                {
                  "time": 7,
                  "value": 300
                }
              ]
            }
          },
          {
            "type": "normal",
            "id": "b7",
            "start": 41.95,
            "duration": 2,
            "volume": 1,
            "ontime": 35,
            "bps": 180,
            "burstOn": 200,
            "burstOff": 180,
            "curves": {
              "ontime": [
                {
                  "time": 0,
                  "value": 35
                },
                {
                  "time": 2,
                  "value": 10
                }
              ],
              "bps": [
                {
                  "time": 0,
                  "value": 180
                },
                {
                  "time": 2,
                  "value": 25
                }
              ],
              "burstOn": [
                {
                  "time": 0,
                  "value": 200
                },
                {
                  "time": 2,
                  "value": 25
                }
              ],
              "burstOff": [
                {
                  "time": 0,
                  "value": 20
                },
                {
                  "time": 2,
                  "value": 180
                }
              ]
            }
          },
          {
            "type": "normal",
            "id": "b8",
            "start": 45.45,
            "duration": 1.5,
            "volume": 1,
            "ontime": 20,
            "bps": 180,
            "burstOn": 200,
            "burstOff": 180,
            "curves": {
              "ontime": [
                {
                  "time": 0,
                  "value": 20
                },
                {
                  "time": 1.5,
                  "value": 10
                }
              ],
              "bps": [
                {
                  "time": 0,
                  "value": 180
                },
                {
                  "time": 1.5,
                  "value": 25
                }
              ],
              "burstOn": [
                {
                  "time": 0,
                  "value": 200
                },
                {
                  "time": 1.5,
                  "value": 25
                }
              ],
              "burstOff": [
                {
                  "time": 0,
                  "value": 20
                },
                {
                  "time": 1.5,
                  "value": 180
                }
              ]
            }
          }
        ]
      },
      {
        "id": "band",
        "power": 1,
        "speakers": true,
        "blocks": [
          {
            "type": "midi",
            "id": "band-b4",
            "start": 18.5,
            "duration": 13.35,
            "offset": 0,
            "fileDuration": 13.35,
            "filename": "Thunderstorm - Beethoven 5 - Band.mid",
            "ontime": 48,
            "volume": 0.7
          }
        ]
      }
    ]
  }
}