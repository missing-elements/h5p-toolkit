// Written by scripts/parts.mjs. Do not edit; run `pnpm parts` in packages/libraries.

/**
 * Each part's `upgrades.js` by folder, its library's code under the licence `libraries.txt` gives:
 * a function that runs it and gives back the steps H5P runs to move older content; `null` for none.
 */
export const upgrades = {
  "flowplayer-1.0": null,
  "FontAwesome-4.5": null,
  "H5P.Accordion-1.0": null,
  "H5P.AdvancedBlanks-1.2": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.AdvancedBlanks'] = (function () {
  return {
    /**
     * Move disableImageZooming from behaviour to media
     *
     * @param {object} parameters Parameters
     * @param {function} finished Callback.
     * @param {object} extras Extras.
     */
    1: {
      1: {
        contentUpgrade: function (parameters, finished, extras) {
          // Overly cautious here like H5P core team
          if (parameters) {
            const newMedia = {
              // Copy old disableImageZooming or set default
              disableImageZooming: parameters.behaviour && parameters.behaviour.disableImageZooming || false,
            };

            // Remove old disableImageZooming
            delete parameters.behaviour.disableImageZooming;

            if (parameters.media) {
              // Copy old media instance parameters
              newMedia.type = parameters.media
            };

            parameters.media = newMedia
          }

          finished(null, parameters, extras);
        }
      }
    }
  };
})();

    return H5PUpgrades["H5P.AdvancedBlanks"]
  },
  "H5P.AdvancedText-1.1": null,
  "H5P.AdventCalendar-0.3": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.AdventCalendar'] = (function () {
  return {
    0: {
      2: function (parameters, finished, extras) {
        parameters.a11y = parameters.a11y || {};

        parameters.a11y.mute = (parameters.l10n && parameters.l10n.mute) ? parameters.l10n.mute : 'Mute audio';
        parameters.a11y.unmute = (parameters.l10n && parameters.l10n.unmute) ? parameters.l10n.unmute : 'Unmute audio';
        parameters.a11y.closeWindow = (parameters.l10n && parameters.l10n.closeWindow) ? parameters.l10n.closeWindow : 'Close window';

        delete parameters.l10n;

        finished(null, parameters, extras);
      },
      3: function (parameters, finished, extras) {
        if (parameters) {
          parameters.modeDoorImage = 'manual'; // Was always manual before

          // Move visual settings to dedicated visuals group
          parameters.visuals = {};
          if (parameters.behaviour) {
            parameters.behaviour.modeDoorPlacement = 'fixed'; // Was always fixed before
            parameters.behaviour.doorPlacementRatio = '6x4'; // Was always 6x4 before
            if (parameters.behaviour.backgroundImage !== undefined) {
              parameters.visuals.backgroundImage = parameters.behaviour.backgroundImage;
              delete parameters.behaviour.backgroundImage;
            }

            if (parameters.behaviour.doorImageTemplate !== undefined) {
              parameters.visuals.doorImageTemplate = parameters.behaviour.doorImageTemplate;
              delete parameters.behaviour.doorImageTemplate;
            }
            if (parameters.behaviour.hideDoorBorder !== undefined) {
              parameters.visuals.hideDoorBorder = parameters.behaviour.hideDoorBorder;
              delete parameters.behaviour.hideDoorBorder;
            }
            else {
              parameters.visuals.hideDoorBorder = false;
            }
            if (parameters.behaviour.hideNumbers !== undefined) {
              parameters.visuals.hideNumbers = parameters.behaviour.hideNumbers;
              delete parameters.behaviour.hideNumbers;
            }
            else {
              parameters.visuals.hideNumbers = false;
            }
            if (parameters.behaviour.hideDoorKnobs !== undefined) {
              parameters.visuals.hideDoorKnobs = parameters.behaviour.hideDoorKnobs;
              delete parameters.behaviour.hideDoorKnobs;
            }
            else {
              parameters.visuals.hideDoorKnobs = false;
            }
            if (parameters.behaviour.hideDoorFrame !== undefined) {
              parameters.visuals.hideDoorFrame = parameters.behaviour.hideDoorFrame;
              delete parameters.behaviour.hideDoorFrame;
            }
            else {
              parameters.visuals.hideDoorFrame = false;
            }
            if (parameters.behaviour.snow !== undefined) {
              parameters.visuals.snow = parameters.behaviour.snow;
              delete parameters.behaviour.snow;
            }
            else {
              parameters.visuals.snow = false;
            }
          }
        }

        // Move audio settings to dedicated audio group
        parameters.audio = {};
        if (parameters.behaviour) {
          if (parameters.behaviour.backgroundMusic !== undefined) {
            parameters.audio.backgroundMusic = parameters.behaviour.backgroundMusic;
            delete parameters.behaviour.backgroundMusic;
          }
          if (parameters.behaviour.autoplay !== undefined) {
            parameters.audio.autoplay = parameters.behaviour.autoplay;
            delete parameters.behaviour.autoplay;
          }
          else {
            parameters.audio.autoplay = false;
          }
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.AdventCalendar"]
  },
  "H5P.AFrame-1.0": null,
  "H5P.AFrameAR-3.1": null,
  "H5P.AFrameOrbitControls-1.3": null,
  "H5P.Agamotto-1.6": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Agamotto'] = (function () {
  return {
    1: {
      3: function (parameters, finished) {
        // Update image items
        if (parameters.items) {
          parameters.items = parameters.items.map( function (item) {
            // Create new image structure
            var newImage = {
              library: 'H5P.Image 1.0',
              // We avoid using H5P.createUUID since this is an upgrade script and H5P function may change
              subContentId: 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (char) {
                var random = Math.random() * 16 | 0, newChar = char === 'x' ? random : (random & 0x3 | 0x8);
                return newChar.toString(16);
              }),
              params: {
                alt: item.labelText || '',
                contentName: 'Image',
                title: item.labelText || '',
                file: item.image
              }
            };

            // Compose new item
            item = {
              description: item.description,
              image: newImage,
              labelText: item.labelText
            };

            return item;
          });
        }

        finished(null, parameters);
      },

      4: function (parameters, finished, extras) {
        // Copy title to new metadata structure if present
        var metadata = {
          title: (extras && extras.metadata && extras.metadata.title) ? extras.metadata.title : parameters.title
        };
        extras.metadata = metadata;

        finished(null, parameters, extras);
      },

      /*
       * Move parameters to behaviour group
       * Remove old single a11y and make object
       */
      5: function (parameters, finished, extras) {
        parameters.behaviour = {
          startImage: 1,
          snap: parameters.snap || true,
          ticks: parameters.ticks || false,
          labels: parameters.labels || false,
          transparencyReplacementColor: parameters.transparencyReplacementColor || '#000000'
        };

        delete parameters.snap;
        delete parameters.ticks;
        delete parameters.labels;
        delete parameters.transparencyReplacementColor;

        parameters.a11y = {
        };

        finished(null, parameters, extras);
      },

      /*
       * Move l10n parameters to a11y group
       */
      6: function (parameters, finished, extras) {
        if (parameters.l10n && parameters.l10n.mute) {
          parameters.a11y.mute = parameters.l10n.mute;
        }

        if (parameters.l10n && parameters.l10n.unmute) {
          parameters.a11y.unmute = parameters.l10n.unmute;
        }

        delete parameters.l10n;

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Agamotto"]
  },
  "H5P.ArithmeticQuiz-1.1": null,
  "H5P.ARScavenger-1.4": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.ARScavenger'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Move parameters.
       * @param {Object} parameters
       * @param {function} finished
       */
      1: function (parameters, finished, extras) {
        if (parameters) {
          if (parameters.titleScreen) {
            parameters.showTitleScreen = parameters.titleScreen.showTitleScreen;
            delete parameters.titleScreen.showTitleScreen;
          }
          if (parameters.endScreen) {
            parameters.showEndScreen = parameters.endScreen.showEndScreen;
            delete parameters.endScreen.showEndScreen;
          }
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.ARScavenger"]
  },
  "H5P.Audio-1.2": null,
  "H5P.Audio-1.5": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Audio'] = (function () {
  return {
    1: {
      3: function (parameters, finished, extras) {
        // Use new copyright information if available. Fallback to old.
        var copyright;

        if (parameters.files && parameters.files.length > 0 && parameters.files[0] !== undefined) {
          copyright = parameters.files[0].copyright;
        }
        else if (parameters && parameters.copyright !== undefined) {
          copyright = parameters.copyright;
        }

        if (copyright) {
          var years = [];
          if (copyright.year) {
            // Try to find start and end year
            years = copyright.year
              .replace(' ', '')
              .replace('--', '-') // Try to check for LaTeX notation
              .split('-');
          }
          var yearFrom = (years.length > 0) ? new Date(years[0]).getFullYear() : undefined;
          var yearTo = (years.length > 0) ? new Date(years[1]).getFullYear() : undefined;

          // Build metadata object
          var metadata = {
            title: copyright.title,
            authors: (copyright.author) ? [{name: copyright.author, role: 'Author'}] : undefined,
            source: copyright.source,
            yearFrom: isNaN(yearFrom) ? undefined : yearFrom,
            yearTo: isNaN(yearTo) ? undefined : yearTo,
            license: copyright.license,
            licenseVersion: copyright.version
          };

          extras = extras || {};
          extras.metadata = metadata;

          parameters.files.forEach(function (file) {
            delete file.copyright;
          });
        }

        // Done
        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Audio"]
  },
  "H5P.AudioRecorder-1.0": null,
  "H5P.Blanks-1.14": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Blanks'] = (function () {
  return {
    1: {
      1: {
        contentUpgrade: function (parameters, finished) {
          // Moved all behavioural settings into "behaviour" group.
          parameters.behaviour = {
            enableRetry: parameters.enableTryAgain === undefined ? true : parameters.enableRetry,
            enableSolutionsButton: true,
            autoCheck: parameters.autoCheck === undefined ? false : parameters.autoCheck,
            caseSensitive: parameters.caseSensitive === undefined ? true : parameters.caseSensitive,
            showSolutionsRequiresInput: parameters.showSolutionsRequiresInput === undefined ? true : parameters.showSolutionsRequiresInput,
            separateLines: parameters.separateLines === undefined ? false : parameters.separateLines
          };
          delete parameters.enableTryAgain;
          delete parameters.enableShowSolution;
          delete parameters.autoCheck;
          delete parameters.caseSensitive;
          delete parameters.showSolutionsRequiresInput;
          delete parameters.separateLines;
          delete parameters.changeAnswer;

          finished(null, parameters);
        }
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Blanks 1.5.
       *
       * Converts task image into media object, adding support for video.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      5: function (parameters, finished) {

        if (parameters.image) {
          // Convert image field to media field
          parameters.media = {
            library: 'H5P.Image 1.0',
            params: {
              file: parameters.image
            }
          };

          // Remove old image field
          delete parameters.image;
        }

        // Done
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Blanks 1.8
       *
       * Move old feedback message to the new overall feedback system.
       *
       * @param {object} parameters
       * @param {function} finished
       */
      8: function (parameters, finished) {
        if (parameters && parameters.score) {
          parameters.overallFeedback = [
            {
              'from': 0,
              'to': 100,
              'feedback': parameters.score
            }
          ];

          delete parameters.score;
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       *
       * @param {[type]} parameters
       * @param {[type]} finished
       * @param {[type]} extras
       * @return {[type]}
       */
      11: function (parameters, finished, extras) {
        // Move value from getTitle() to metadata title
        if (parameters && parameters.text) {
          extras = extras || {};
          extras.metadata = extras.metadata || {};
          extras.metadata.title = parameters.text.replace(/<[^>]*>?/g, '');
        }
        finished(null, parameters, extras);
      },
      /*
       * Upgrades content parameters to support Blanks 1.9
       *
       * Move disableImageZooming from behaviour to media
       *
       * @param {object} parameters
       * @param {function} finished
       */
      12: function (parameters, finished) {
      // If image has been used, move it down in the hierarchy and add disableImageZooming
        if (parameters && parameters.media) {
          parameters.media = {
            type: parameters.media,
            disableImageZooming: (parameters.behaviour && parameters.behaviour.disableImageZooming) ? parameters.behaviour.disableImageZooming : false
          };
        }

        // Delete old disableImageZooming
        if (parameters && parameters.behaviour) {
          delete parameters.behaviour.disableImageZooming;
        }
        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Blanks"]
  },
  "H5P.BranchingQuestion-1.0": null,
  "H5P.BranchingScenario-1.11": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.BranchingScenario'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       *
       * Add new default parameters.
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      4: function (parameters, finished, extras) {
        // Sanitization
        parameters.branchingScenario = parameters.branchingScenario || {};
        parameters.branchingScenario.content = parameters.branchingScenario.content || [];
        parameters.branchingScenario.behaviour = parameters.branchingScenario.behaviour || {};

        // Set behvaior paramter for each content
        parameters.branchingScenario.content.forEach( function (contentNode) {
          if (!contentNode.contentBehaviour) {
            contentNode.contentBehaviour = "useBehavioural";
          }
          if (!contentNode.forceContentFinished) {
            contentNode.forceContentFinished = "useBehavioural";
          }
        });

        // Global backwards navigation default value
        if (!parameters.branchingScenario.behaviour.enableBackwardsNavigation) {
          parameters.branchingScenario.behaviour.enableBackwardsNavigation = false;
        }

        if (!parameters.branchingScenario.behaviour.forceContentFinished) {
          parameters.branchingScenario.behaviour.forceContentFinished = false;
        }

        finished(null, parameters, extras);
      },
      5: function (parameters, finished, extras) {
        // Sanitization
        parameters.branchingScenario = parameters.branchingScenario || {};
        parameters.branchingScenario.scoringOptionGroup = parameters.branchingScenario.scoringOptionGroup || {};

        // Change from scoringOption to scoringGroup
        parameters.branchingScenario.scoringOptionGroup.scoringOption = parameters.branchingScenario.scoringOption || "no-score";
        delete  parameters.branchingScenario.scoringOption;
        // Don't want to change behaviour of old content
        parameters.branchingScenario.scoringOptionGroup.includeInteractionsScores = false;
        finished(null, parameters, extras);
      },
    }
  };
})();

    return H5PUpgrades["H5P.BranchingScenario"]
  },
  "H5P.Chart-1.2": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Chart'] = (function () {
  return {
    1: {

      /**
       * Upgrades old background selector values to work with new
       * background selector
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      1: function (parameters, finished) {
        parameters.listOfTypes.forEach(function (type) {
          type.color = '#' + type.color;
          type.fontColor = '#' + type.fontColor;
        });

        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Chart"]
  },
  "H5P.CKEditor-1.0": null,
  "H5P.Collage-0.3": null,
  "H5P.Column-1.22": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Column'] = (function () {
  return {
    1: {

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Column 1.10.
       *
       * - Converts H5P.AppearIn to H5P.AdvancedText
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      10: function (parameters, finished) {

        if (parameters && parameters.content) {

          // Go through content
          for (var i = 0; i < parameters.content.length; i++) {
            if (parameters.content[i] && parameters.content[i].content) {

              const content = parameters.content[i].content;
              if (content.library && content.library.split(' ')[0] === 'H5P.AppearIn') {

                content.library = 'H5P.AdvancedText 1.1';

                content.params = content.params || {};
                let roomName = '';
                if (content.params.appearRoom) {
                  roomName = content.params.appearRoom;
                }

                content.params.text = '<p>AppearIn support for embedded rooms has been deprecated and is no longer maintained. Access your room in a new tab with the following <a target="_blank" href="https://appear.in/' + roomName + '">link.</a></p>';
              }
            }
          }
        }

        // Done
        finished(null, parameters);
      }

    }
  };
})();

    return H5PUpgrades["H5P.Column"]
  },
  "H5P.Components-1.0": null,
  "H5P.ContinuousText-1.2": null,
  "H5P.Cornell-0.3": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Cornell'] = (function () {
  return {
    0: {
      /**
       * Asynchronous content upgrade hook.
       *
       * Remove behaviour settings.
       *
       * @param {object} parameters Parameters.
       * @param {function} finished Callback.
       * @param {object} extras Extras.
       */
      3: function (parameters, finished, extras) {
        if (parameters) {
          delete parameters.behaviour;
        }

        finished(null, parameters, extras);
      }
    }
  };
})();
    return H5PUpgrades["H5P.Cornell"]
  },
  "H5P.CoursePresentation-1.27": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.CoursePresentation'] = (function () {
  return {
    1: {
      2: function (parameters, finished) {
        // Allows overriding of buttons for subcontent.
        parameters.override = {
          overrideButtons: true,
          overrideShowSolutionButton: parameters.showSolutions === undefined ? true : parameters.showSolutions,
          overrideRetry: true
        };
        delete parameters.showSolutions;

        var i, j, slide;

        // Determine if keywords has been removed
        var keywordsRemoved = true;
        for (i = 0; i < parameters.slides.length; i++) {
          slide = parameters.slides[i];
          if (keywordsRemoved && slide.keywords !== undefined) {
            keywordsRemoved = false;
            break;
          }
        }

        if (!keywordsRemoved) {
          // Move and resize elements
          for (i = 0; i < parameters.slides.length; i++) {
            slide = parameters.slides[i];

            if (slide.elements !== undefined) {
              for (j = 0; j < slide.elements.length; j++) {
                var element = slide.elements[j];

                element.x += 31.25;
                element.width *= 0.6875;
              }
            }
          }
        }

        // Move slides inside presentation wrapper.
        parameters.presentation = {
          slides: parameters.slides,
          keywordListEnabled: !keywordsRemoved,
          keywordListAlwaysShow: true,
          keywordListAutoHide: false,
          keywordListOpacity: 90
        };
        delete parameters.slides;
        finished(null, parameters);
      },
      3: function (parameters, finished) {
        delete parameters.l10n.goHome;
        delete parameters.l10n.scrollLeft;
        delete parameters.l10n.jumpToSlide;
        delete parameters.l10n.scrollRight;
        delete parameters.l10n.goToSlide;

        parameters.l10n.fullscreen = 'fullscreen';
        parameters.l10n.exitFullscreen = 'Exit fullscreen';
        parameters.l10n.prevSlide = 'Previous slide';
        parameters.l10n.nextSlide = 'Next slide';
        parameters.l10n.currentSlide = 'Current slide';
        parameters.l10n.lastSlide = 'Last slide';
        parameters.l10n.solutionModeTitle = 'Exit solution mode';
        parameters.l10n.solutionModeText = 'Solution Mode:';
        parameters.l10n.solutionModeUnderlined = 'Close';
        parameters.l10n.summaryMultipleTaskText = 'Text when multiple tasks on a page';
        parameters.l10n.scoreMessage = 'You achieved:';
        parameters.l10n.shareFacebook = 'Share on Facebook';
        parameters.l10n.shareTwitter = 'Share on Twitter';

        finished(null, parameters);
      },
      4: function (parameters, finished) {
        var slides = parameters.presentation.slides;
        for (var i = 0; i < slides.length; i++) {
          if (slides[i].elements !== undefined) {
            for (var j = 0; j < slides[i].elements.length; j++) {
              if (slides[i].elements[j].action && slides[i].elements[j].action.subContentId === undefined) {
                // NOTE: We avoid using H5P.createUUID since this is an upgrade script and H5P function may change in the
                // future
                slides[i].elements[j].action.subContentId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (char) {
                  var random = Math.random()*16|0, newChar = char === 'x' ? random : (random&0x3|0x8);
                  return newChar.toString(16);
                });
              }
            }
          }
        }
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support CP 1.5.
       *
       * Converts H5P.Text elements into H5P.AdvancedText. This is to support
       * more styling options for text.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      5: function (parameters, finished) {
        var slides = parameters.presentation.slides;

        // Go through slides and elements
        for (var i = 0; i < slides.length; i++) {
          if (slides[i].elements !== undefined) {
            for (var j = 0; j < slides[i].elements.length; j++) {
              var element = slides[i].elements[j];

              // Check if element type is text
              if (element.action && element.action.library &&
                  element.action.library.split(' ')[0] === 'H5P.Text') {
                element.action.library = 'H5P.AdvancedText 1.0';
              }
            }
          }
        }

        // Done
        finished(null, parameters);
      },

      /**
       * Increases width of H5P.AdvancedText to make old content keep proper dimensions.
       *
       * @param parameters
       * @param finished
       */
      6: function (parameters, finished) {
        var slides = parameters.presentation.slides;

        // Go through slides and elements
        for (var i = 0; i < slides.length; i++) {
          if (slides[i].elements !== undefined) {
            for (var j = 0; j < slides[i].elements.length; j++) {
              var element = slides[i].elements[j];

              // Check if element type is text
              if (element.action && element.action.library &&
                  (element.action.library.split(' ')[0] === 'H5P.AdvancedText' ||
                    element.action.library.split(' ')[0] === 'H5P.ContinuousText'
                  )) {
                element.width += 1.7;
                element.height += 3;
              }
            }
          }
        }

        // Done
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support CP 1.10.
       *
       * Converts overriding checkboxes into select fields with three
       * options each.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      10: function (parameters, finished) {

        if (parameters.override) {
          if (parameters.override.overrideButtons) {
            // Set new variables
            parameters.override.showSolutionButton =
                (parameters.override.overrideShowSolutionButton ? 'on' : 'off');
            parameters.override.retryButton =
                (parameters.override.overrideRetry ? 'on' : 'off');
          }

          // Remove old field variables
          delete parameters.override.overrideButtons;
          delete parameters.override.overrideShowSolutionButton;
          delete parameters.override.overrideRetry;
        }

        // Done
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support CP 1.11.
       *
       * Set overriding checkbox `enablePrintButton` to true for
       * old versions of CP.
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      11: function (parameters, finished) {
        if (parameters.override) {
          parameters.override.enablePrintButton = true;
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support CP 1.12.
       *
       * Fixes color selector widget upgrade
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      12: function (parameters, finished) {
        if (parameters.presentation) {
          if (parameters.presentation.globalBackgroundSelector &&
              parameters.presentation.globalBackgroundSelector.fillGlobalBackground) {
            parameters.presentation.globalBackgroundSelector.fillGlobalBackground =
              '#' + parameters.presentation.globalBackgroundSelector.fillGlobalBackground;
          }

          if (parameters.presentation.slides) {
            parameters.presentation.slides.forEach(function (slide) {
              if (slide.slideBackgroundSelector &&
                  slide.slideBackgroundSelector.fillSlideBackground) {
                slide.slideBackgroundSelector.fillSlideBackground =
                  '#' + slide.slideBackgroundSelector.fillSlideBackground;
              }
            });
          }
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support CP 1.17.
       *
       * - Adds small as default for button size
       * - Converts H5P.AppearIn to H5P.AdvancedText
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      17: function (parameters, finished) {

        // Adds small as default for button size
        if (parameters.presentation) {
          if (parameters.presentation.slides) {
            parameters.presentation.slides.forEach(function (slide) {
              if (slide.elements) {
                slide.elements.forEach(function (element) {
                  if (element.displayAsButton) {
                    element.buttonSize = 'small';
                  }
                });
              }
            });
          }
        }

        // Converts H5P.AppearIn to H5P.AdvancedText
        if (parameters && parameters.presentation && parameters.presentation.slides) {
          var slides = parameters.presentation.slides;

          // Go through slides and elements
          for (var i = 0; i < slides.length; i++) {
            if (slides[i].elements !== undefined) {
              for (var j = 0; j < slides[i].elements.length; j++) {
                var element = slides[i].elements[j];

                // Check if element type is text
                if (element.action && element.action.library &&
                    element.action.library.split(' ')[0] === 'H5P.AppearIn') {

                  element.action.library = 'H5P.AdvancedText 1.1';

                  var roomName = '';

                  element.action.params = element.action.params || {};

                  if (element.action.params.appearRoom) {
                    roomName = element.action.params.appearRoom;
                  }

                  var userMessage = '<p>AppearIn support for embedded rooms has been deprecated and is no longer maintained. Access your room in a new tab with the following <a target="_blank" href="https://appear.in/' + roomName + '">link.</a></p>';

                  element.action.params.text = userMessage;
                }
              }
            }
          }
        }

        // Done
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support CP 1.21.
       *
       * Set bgcolor hard to old default bgcolor if not set and no global background set
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      21: function (parameters, finished) {
        if (parameters && parameters.presentation) {
          const presentation = parameters.presentation;

          // Check for global background
          const globalBackground = presentation && presentation.globalBackgroundSelector &&
            (presentation.globalBackgroundSelector.fillGlobalBackground || presentation.globalBackgroundSelector.imageGlobalBackground);

          if (globalBackground === undefined && presentation.slides) {
            const slides = presentation.slides;
            slides.forEach(function (slide) {
              if (slide.slideBackgroundSelector) {
                // Old CPs should keep the previous default bgcolor
                const bg = slide.slideBackgroundSelector;
                if (!bg.fillSlideBackground && !bg.imageSlideBackground) {
                  bg.fillSlideBackground = '#e8e6e7';
                }
              }
            });
          }
        }

        // Done
        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.CoursePresentation"]
  },
  "H5P.Crossword-0.5": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Crossword'] = (function () {
  return {
    0: {
      /**
       * Asynchronous content upgrade hook.
       *
       * Add new background parameter, was black by default.
       * Add new scoreWords parameter, was false by default.
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      2: function (parameters, finished, extras) {
        parameters.behaviour.backgroundColor = '#000000';
        parameters.behaviour.scoreWords = false;

        finished(null, parameters, extras);
      },
      /**
       * Asynchronous content upgrade hook.
       *
       * Add new applyPenalties parameter, was true by default.
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      3: function (parameters, finished, extras) {
        parameters.behaviour.applyPenalties = true;

        finished(null, parameters, extras);
      },
      /**
       * Asynchronous content upgrade hook.
       *
       * Move options to new theme group.
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      4: function (parameters, finished, extras) {
        if (parameters && parameters.behaviour) {
          parameters.theme = {
            backgroundColor: '#173354',
            gridColor: '#000000',
            cellBackgroundColor: '#ffffff',
            cellColor: '#000000',
            clueIdColor: '#606060',
            cellBackgroundColorHighlight: '#3e8de8',
            cellColorHighlight: '#ffffff',
            clueIdColorHighlight: '#e0e0e0'
          };

          if (parameters.behaviour.backgroundImage) {
            parameters.theme.backgroundImage = parameters.behaviour.backgroundImage;
          }
          delete parameters.behaviour.backgroundImage;

          if (parameters.behaviour.backgroundColor) {
            parameters.theme.backgroundColor = parameters.behaviour.backgroundColor;
          }
          delete parameters.behaviour.backgroundColor;
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Crossword"]
  },
  "H5P.Dialogcards-1.9": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Dialogcards'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support DQ 1.4.
       *
       * Converts text and answer into rich text.
       * Escapes 'dangerous' symbols.
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      4: function (parameters, finished) {
        // The old default was to scale the text and not the card
        parameters.behaviour = {
          scaleTextNotCard: true
        };

        // Complete
        finished(null, parameters);
      },

      7: function (parameters, finished, extras) {
        var extrasOut = extras || {};
        // Copy html-free title to new metadata structure if present
        var title = parameters.title || ((extras && extras.metadata) ? extras.metadata.title : undefined);
        if (title) {
          title = title.replace(/<[^>]*>?/g, '');
        }
        extrasOut.metadata = {
          title: title
        };

        finished(null, parameters, extrasOut);
      },

      9: function (parameters, finished, extras) {
        if (parameters && parameters.dialogs && Array.isArray(parameters.dialogs)) {
          /*
           * Regardless of what alignment was set in the editor, the stylesheet
           * would always center the text. For not breaking the view of existing
           * content, set all text to be centered in params - can be changed by
           * user in the editor after upgrade.
           */
          parameters.dialogs.forEach(function (dialog) {
            // Update text on front
            if (typeof dialog.text === 'string') {
              if (dialog.text.substr(0, 2) !== '<p') {
                dialog.text = '<p style="text-align: center;">' + dialog.text + '</p>'; // was plain text
              }
              else {
                dialog.text = dialog.text.replace(/<p[^>]*>/g, '<p style="text-align: center;">');
              }
            }

            // Update text on back
            if (typeof dialog.answer === 'string') {
              if (dialog.answer.substr(0, 2) !== '<p') {
                dialog.answer = '<p style="text-align: center;">' + dialog.answer + '</p>'; // was plain text
              }
              else {
                dialog.answer = dialog.answer.replace(/<p[^>]*>/g, '<p style="text-align: center;">');
              }
            }
          });
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Dialogcards"]
  },
  "H5P.Dictation-1.3": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Dictation'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       *
       * Move parameters in Behavioural Settings.
       * Correct use of enableSolution => enableSolutionsButton
       *
       * @param {object} parameters
       * @param {function} finished
       * @param extras
       */
      1: function (parameters, finished, extras) {
        if (parameters && parameters.behaviour) {
          const behaviour = parameters.behaviour;

          behaviour.scoring = {
            ignorePunctuation: (typeof behaviour.ignorePunctuation === 'boolean') ? behaviour.ignorePunctuation : true,
            zeroMistakeMode: (typeof behaviour.zeroMistakeMode === 'boolean') ? behaviour.zeroMistakeMode : false,
            typoFactor: behaviour.typoFactor || '100'
          };

          behaviour.textual = {
            wordSeparator: behaviour.wordSeparator || ' ',
            overrideRTL: behaviour.overrideRTL || 'auto',
            autosplit: (typeof behaviour.autosplit === 'boolean') ? behaviour.autosplit : true
          };

          behaviour.feedbackPresentation = {
            customTypoDisplay: (typeof behaviour.customTypoDisplay === 'boolean') ? behaviour.customTypoDisplay : false,
            alternateSolution: behaviour.alternateSolution || 'first'
          };

          behaviour.enableSolutionsButton = (typeof behaviour.enableSolution === 'boolean') ? behaviour.enableSolution : true;

          delete behaviour.ignorePunctuation;
          delete behaviour.zeroMistakeMode;
          delete behaviour.typoFactor;
          delete behaviour.wordSeparator;
          delete behaviour.overrideRTL;
          delete behaviour.autosplit;
          delete behaviour.customTypoDisplay;
          delete behaviour.alternateSolution;
          delete behaviour.enableSolution;
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Dictation"]
  },
  "H5P.DocumentationTool-1.8": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.DocumentationTool'] = (function () {
  return {
    1: {
      7: function (parameters, finished, extras) {
        // Copy title to new metadata structure if present
        var metadata = {
          title: parameters.taskDescription || ((extras && extras.metadata) ? extras.metadata.title : undefined)
        };
        extras.metadata = metadata;

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.DocumentationTool"]
  },
  "H5P.DocumentExportPage-1.5": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.DocumentExportPage'] = (function () {
  return {
    1: {
      4: function (parameters, finished, extras) {
        extras = extras || {};
        extras.metadata = extras.metadata || {};

        if (parameters && parameters.title) {
          extras.metadata.title = parameters.title.replace(/<[^>]*>?/g, '');
        }
        else if (!extras.metadata.title) {
          extras.metadata.title = 'Document Export Page';
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.DocumentExportPage"]
  },
  "H5P.DragNBar-1.4": null,
  "H5P.DragNBar-1.5": null,
  "H5P.DragNDrop-1.1": null,
  "H5P.DragNResize-1.2": null,
  "H5P.DragQuestion-1.15": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.DragQuestion'] = (function () {
  return {
    1: {
      1: {
        contentUpgrade: function (parameters, finished) {
          // Moved all behavioural settings into "behaviour" group.
          parameters.behaviour = {
            enableRetry: parameters.enableTryAgain === undefined ? true : parameters.enableTryAgain,
            preventResize: parameters.preventResize === undefined ? true : parameters.preventResize,
            singlePoint: parameters.singlePoint === undefined ? true : parameters.singlePoint,
            showSolutionsRequiresInput: parameters.showSolutionsRequiresInput === undefined ? true : parameters.showSolutionsRequiresInput
          };
          delete parameters.enableTryAgain;
          delete parameters.preventResize;
          delete parameters.singlePoint;
          delete parameters.showSolutionsRequiresInput;

          finished(null, parameters);
        }
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support DQ 1.4.
       *
       * Converts H5P.Text elements into H5P.AdvancedText. This is to support
       * more styling options for text.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      4: function (parameters, finished) {
        if (parameters.question !== undefined && parameters.question.task !== undefined && parameters.question.task.elements !== undefined) {
          var elements = parameters.question.task.elements;

          // Go through elements
          for (var i = 0; i < elements.length; i++) {
            var element = elements[i];

            // Check if element type is text
            if (element && element.type && element.type.library &&
                element.type.library.split(' ')[0] === 'H5P.Text') {
              element.type.library = 'H5P.AdvancedText 1.0';
            }
          }
        }
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Drag Question 1.11
       *
       * 1. Move old feedback message to the new overall feedback system.
       * 2. Group tip with feedback
       * 3. Do not show the new score points for old content being upgraded.
       * 4. Relocate fields in the editor
       *
       * @param {object} parameters
       * @param {function} finished
       */
      11: function (parameters, finished) {

        // Move old feedback message to the new overall feedback system.
        if (parameters && parameters.feedback) {
          parameters.overallFeedback = [
            {
              'from': 0,
              'to': 100,
              'feedback': parameters.feedback
            }
          ];

          delete parameters.feedback;
        }

        // Group tip with feedback
        if (parameters.question !== undefined &&
            parameters.question.task !== undefined &&
            parameters.question.task.dropZones !== undefined ) {

          var dropZones = parameters.question.task.dropZones;
          for (var i = 0; i < dropZones.length; i++) {
            var dropZone = dropZones[i];
            var tip = (dropZone !== undefined && dropZone.tip !== undefined && typeof dropZone.tip === 'string') ? dropZone.tip : '';

            // Create the new group-structure
            delete dropZone.tip;
            dropZone.tipsAndFeedback = {
              tip: tip,
              feedbackOnCorrect: '',
              feedbackOnIncorrect: ''
            };
          }
        }

        // Hide score points for old content
        if (!parameters.behaviour) {
          parameters.behaviour = {};
        }

        // Move fields into behaviour and remove the old values
        parameters.behaviour.backgroundOpacity = parameters.backgroundOpacity;
        delete parameters.backgroundOpacity;
        if (parameters.question !== undefined && parameters.question.settings !== undefined) {
          parameters.behaviour.dropZoneHighlighting = parameters.question.settings.dropZoneHighlighting;
          parameters.behaviour.autoAlignSpacing = parameters.question.settings.autoAlignSpacing;
          parameters.behaviour.enableFullScreen = parameters.question.settings.enableFullScreen;
          delete parameters.question.settings.dropZoneHighlighting;
          delete parameters.question.settings.autoAlignSpacing;
          delete parameters.question.settings.enableFullScreen;
        }

        // Done
        finished(null, parameters);
      },
      13: function (parameters, finished, extras) {
        var metadata = extras.metadata || {};
        if (parameters.question && parameters.question.settings) {
          // Set new show title parameter
          if (parameters.behaviour) {
            parameters.behaviour.showTitle = parameters.question.settings.showTitle || false;
          }

          metadata.title = parameters.question.settings.questionTitle || ((extras && extras.metadata) ? extras.metadata.title : undefined);

          // Remove old parameter
          delete parameters.question.settings.questionTitle;
          delete parameters.question.settings.showTitle;
        }
        extras.metadata = metadata;

        finished(null, parameters, extras);
      },
      14: function (parameters, finished, extras) {
        const taskParams = parameters.question.task;
        if (taskParams.dropZones && taskParams.elements) {
          const dropZones = taskParams.dropZones;
          // Go through and check if there are any draggables that should not be
          // there.
          const draggables = taskParams.elements;
          dropZones.forEach((dropzone, index) => {
            dropzone.correctElements = dropzone.correctElements.filter((draggableId) => {
              // Check for existence first
              const draggableExists = draggables.length > parseInt(draggableId);
              if (!draggableExists) {
                return false;
              }

              // Check if the draggable can be dropped in the dropzone
              const draggableParams = draggables[parseInt(draggableId)];
              const canBeDropped = draggableParams.dropZones.includes(index.toString());
              return canBeDropped;
            });
          });
        }

        finished(null, parameters, extras);
      },
      15: function (parameters, finished, extras) {
        if (typeof parameters?.behaviour === 'object' && parameters.behaviour !== null) {
          // Do not show new design feature for old content.
          parameters.behaviour.dragHandleVisibility = false;
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.DragQuestion"]
  },
  "H5P.DragText-1.10": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.DragText'] = (function () {
  return {
    1: {
      1: {
        contentUpgrade(parameters, finished) {
          // Moved all behavioural settings into "behaviour" group.
          parameters.behaviour = {
            enableRetry: parameters.enableTryAgain === undefined ? true : parameters.enableTryAgain,
            enableSolutionsButton: parameters.enableShowSolution === undefined ? true : parameters.enableShowSolution,
            instantFeedback: parameters.instantFeedback === undefined ? false : parameters.instantFeedback,
          };
          delete parameters.enableTryAgain;
          delete parameters.enableShowSolution;
          delete parameters.instantFeedback;

          finished(null, parameters);
        },
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support DragText 1.6
       *
       * Move old feedback message to the new overall feedback system.
       *
       * @param {object} parameters
       * @param {function} finished
       */
      6(parameters, finished) {
        if (parameters && parameters.score) {
          parameters.overallFeedback = [
            {
              from: 0,
              to: 100,
              feedback: parameters.score,
            },
          ];

          delete parameters.score;
        }

        finished(null, parameters);
      },

      8(parameters, finished, extras) {
        const title = (parameters) ? parameters.taskDescription : 'Drag the Words';
        extras = extras || {};
        extras.metadata = extras.metadata || {};

        if (title) {
          extras.metadata.title = title.replace(/<[^>]*>?/g, '');
        }

        finished(null, parameters, extras);
      },
    },
  };
}());

    return H5PUpgrades["H5P.DragText"]
  },
  "H5P.Essay-1.5": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Essay'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       *
       * Add new default parameters.
       *
       * @param {Object} parameters
       * @param {function} finished
       */
      2: function (parameters, finished, extras) {
        parameters.media = {};
        parameters.behaviour.pointsHost = 1;
        parameters.ariaYourResult = 'You got @score out of @total points';
        parameters.ariaNavigatedToSolution = 'Navigated to newly included sample solution after textarea.';

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Essay"]
  },
  "H5P.ExportableTextArea-1.3": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.ExportableTextArea'] = (function () {
  return {
    1: {
      3: function (parameters, finished, extras) {
        var title;

        if (parameters) {
          title = parameters.label;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : '');

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.ExportableTextArea"]
  },
  "H5P.FindTheWords-1.4": null,
  "H5P.Flashcards-1.7": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Flashcards'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Upgrades parameters to support alternative answers separated by |.
       *
       * @params {object} parameters Parameters.
       * @params {function} Callback to pass new values to.
       * @params {object} extras Extras such as metadata.
       */
      6(parameters, finished, extras) {
        if (parameters && Array.isArray(parameters.cards)) {
          // Escape | in answers
          for (let i = 0; i < parameters.cards.length; i++) {
            if (typeof parameters.cards[i].answer === 'string') {
              parameters.cards[i].answer = parameters.cards[i].answer
                .replace(/\|/g, '\\|');
            }
          }
        }

        // Done
        finished(null, parameters, extras);
      },
      7(parameters, finished, extras) {
        if (parameters && Array.isArray(parameters.cards)) {
          for (let i = 0; i < parameters.cards.length; i++) {
            if (typeof parameters.cards[i].answer === 'string') {
              parameters.cards[i].answer = parameters.cards[i].answer
                .replace(/\\\|/g, '__TO_BE_AN_UNESCAPED_PIPE__') // Replace escaped pipe symbol with placeholder
                .replace(/\|/g, '__TO_BE_AN_UNESCAPED_FORWARD_SLASH__') // Replace pipe symbol with placeholder
                .replace(/\//g, '__TO_BE_AN_ESCAPED_FORWARD_SLASH__') // Replace slash placeholder
                .replace(/__TO_BE_AN_UNESCAPED_PIPE__/g, '|')
                .replace(/__TO_BE_AN_UNESCAPED_FORWARD_SLASH__/g, '/')
                .replace(/__TO_BE_AN_ESCAPED_FORWARD_SLASH__/g, '\\/');
            }
          }
        }
        finished(null, parameters, extras);
      },
    },
  };
}());

    return H5PUpgrades["H5P.Flashcards"]
  },
  "H5P.FontIcons-1.0": null,
  "H5P.FreeTextQuestion-1.0": null,
  "H5P.GameMap-1.5": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

/**
 * Upgrades for the Game Map content type.
 */
H5PUpgrades['H5P.GameMap'] = (() => {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Game Map 1.2.
       * Turns Summary 1.10 into Single Choice Set 1.11.
       * @param {object} parameters Content parameters.
       * @param {function} finished Callback when finished.
       * @param {object} extras Extra parameters such as metadata, etc.
       */
      2: (parameters, finished, extras) => {

        // Roaming mode does not set all paths as cleared anymore.
        if (parameters.behaviour?.map?.roaming === 'free') {
          parameters.visual = parameters.visual ?? {};
          parameters.visual.path.style = parameters.visual.path.style ?? {};
          parameters.visual.path.style.colorPath = parameters.visual.path.style.colorPathCleared;
        }

        let elements = parameters?.gamemapSteps?.gamemap?.elements;

        if (Array.isArray(elements)) {
          parameters.gamemapSteps.gamemap.elements = elements.map((element) => {
            if (
              typeof element.contentType !== 'object' ||
              element === null ||
              element.contentType.library !== 'H5P.Summary 1.10'
            ) {
              return element; // Not a Summary
            }

            /*
             * Convert parmas of Summary 1.10 to Single Choice Set 1.11.
             * Will forfeit tips and up to 2 distractors from Summary, because
             * Single Choice Set does not allow tips and only has 3 distractors.
             */
            element.contentType = {
              ...element.contentType,
              library: 'H5P.SingleChoiceSet 1.11',
              metadata: {
                ...element.contentType.metadata ?? {},
                contentType: 'Single Choice Set'
              },
              params: {
                behaviour: {
                  autoContinue: true,
                  enableRetry: true,
                  enableSolutionsButton: true,
                  passPercentage: 100,
                  soundEffectsEnabled: true,
                  timeoutCorrect: 2000,
                  timeoutWrong: 3000
                },
                choices: (element.contentType.params?.summaries ?? []).map(
                  (summary) => {
                    summary.question = element.contentType.params?.intro ?? '';
                    summary.answers = summary.summary ?? [];
                    delete summary.summary;
                    delete summary.tip;

                    return summary;
                  }
                ),
                l10n: {
                  nextButtonLabel: 'Next question',
                  showSolutionButtonLabel: 'Show solution',
                  retryButtonLabel: 'Retry',
                  solutionViewTitle: 'Solution list',
                  correctText: 'Correct!',
                  incorrectText: 'Incorrect!',
                  shouldSelect: 'Should have been selected',
                  shouldNotSelect: 'Should not have been selected',
                  muteButtonLabel: 'Mute feedback sound',
                  closeButtonLabel: 'Close',
                  slideOfTotal: 'Slide :num of :total',
                  scoreBarLabel: 'You got :num out of :total points',
                  solutionListQuestionNumber: 'Question :num',
                  a11yShowSolution: 'Show the solution. The task will be marked with its correct solution.',
                  a11yRetry: 'Retry the task. Reset all responses and start the task over again.'
                },
                overallFeedback: element.contentType.params?.overallFeedback ??
                  [{ from: 0, to: 100 }]
              }
            };

            return element;
          });
        }

        finished(null, parameters, extras);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Game Map 1.4.
       * Turns exercises into list of exercise bundles.
       * Turns minValue into restrictions.
       * Delete obsolete translaton fields.
       * @param {object} parameters Content parameters.
       * @param {function} finished Callback when finished.
       * @param {object} extras Extra parameters such as metadata, etc.
       */
      4: (parameters, finished, extras) => {
        if (Array.isArray(parameters?.gamemapSteps?.gamemap?.elements)) {
          parameters.gamemapSteps.gamemap.elements = parameters.gamemapSteps.gamemap.elements.map((element) => {
            element.contentsList = element.contentType ? [{ contentType: element.contentType }] : [];
            delete element.contentType;

            element.accessRestrictions = element.accessRestrictions ?? {};
            if (element.accessRestrictions?.minScore === undefined) {
              element.accessRestrictions = {
                allOrAnyRestrictionSet: 'all',
                restrictionSetList: [
                  {
                    allOrAnyRestriction: 'any',
                    restrictionList: [
                      {
                        restrictionType: 'totalScore',
                        totalScoreOperator: 'greaterThan',
                      }
                    ]
                  },
                ]
              };
            }
            else {
              const minScore = element.accessRestrictions.minScore;
              element.accessRestrictions = {
                allOrAnyRestrictionSet: 'any',
                restrictionSetList: [
                  {
                    allOrAnyRestriction: 'any',
                    restrictionList: [
                      {
                        restrictionType: 'totalScore',
                        totalScoreGroup: {
                          totalScoreOperator: 'greaterThan',
                          totalScoreValue: minScore
                        }
                      },
                      {
                        restrictionType: 'totalScore',
                        totalScoreGroup: {
                          totalScoreOperator: 'equalTo',
                          totalScoreValue: minScore
                        }
                      }
                    ]
                  }
                ]
              };
            }

            return element;
          });
        }

        if (parameters.l10n) {
          delete parameters.l10n.confirmAccessDeniedMinScore;
          delete parameters.l10n.noBackground;
        }

        finished(null, parameters, extras);
      }
    },
  };
})();

    return H5PUpgrades["H5P.GameMap"]
  },
  "H5P.GoalsAssessmentPage-1.4": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.GoalsAssessmentPage'] = (function () {
  return {
    1: {
      4: function (parameters, finished, extras) {
        var title;

        if (parameters) {
          title = parameters.title;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'Goals Assessment Page');

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.GoalsAssessmentPage"]
  },
  "H5P.GoalsPage-1.5": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.GoalsPage'] = (function () {
  return {
    1: {
      5: function (parameters, finished, extras) {
        var title;

        if (parameters) {
          title = parameters.title;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'Goals Page');

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.GoalsPage"]
  },
  "H5P.GoToQuestion-1.3": null,
  "H5P.GoToScene-0.1": null,
  "H5P.GuessTheAnswer-1.5": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.GuessTheAnswer'] = (function () {
  /**
   * Generates a new UUID
   *
   * @return {string}
   */
  var generateUUID = function() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(char) {
      var random = Math.random()*16|0, newChar = char === 'x' ? random : (random&0x3|0x8);
      return newChar.toString(16);
    });
  };

  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Guess the Answer 1.2.
       *
       * Replace the image with optional media (both image and video)
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      2: function (parameters, finished) {
        if (parameters.solutionImage) {
          parameters.media = {
            library: 'H5P.Image 1.0',
            subContentId: generateUUID(),
            params: {
              contentName: 'Image',
              file: parameters.solutionImage,
              alt:'',
              title: ''
            }
          };

          delete parameters.solutionImage
        }

        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.GuessTheAnswer"]
  },
  "H5P.GuidedTour-1.0": null,
  "H5P.IFrameEmbed-1.0": null,
  "H5P.Image-1.1": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Image'] = (function () {
  return {
    1: {
      1: function (parameters, finished, extras) {
        // Use new copyright information if available. Fallback to old.
        var copyright;
        if (parameters.file && parameters.file.copyright !== undefined) {
          copyright = parameters.file.copyright;
        }
        else if (parameters && parameters.copyright !== undefined) {
          copyright = parameters.copyright;
        }

        if (copyright) {
          var years = [];
          if (copyright.year) {
            // Try to find start and end year
            years = copyright.year
              .replace(' ', '')
              .replace('--', '-') // Try to check for LaTeX notation
              .split('-');
          }
          var yearFrom = (years.length > 0) ? new Date(years[0]).getFullYear() : undefined;
          var yearTo = (years.length > 0) ? new Date(years[1]).getFullYear() : undefined;

          // Build metadata object
          var metadata = {
            title: copyright.title,
            authors: (copyright.author) ? [{name: copyright.author, role: 'Author'}] : undefined,
            source: copyright.source,
            yearFrom: isNaN(yearFrom) ? undefined : yearFrom,
            yearTo: isNaN(yearTo) ? undefined : yearTo,
            license: copyright.license,
            licenseVersion: copyright.version
          };

          extras = extras || {};
          extras.metadata = metadata;

          if (parameters.file) {
            delete parameters.file.copyright;
          }
          delete parameters.copyright;
        }

        // Done
        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Image"]
  },
  "H5P.ImageHotspotQuestion-1.8": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.ImageHotspotQuestion'] = (function () {
  return {
    1: {
      8: function (parameters, finished, extras) {
        var extrasOut = extras || {};

        // Copy title to new metadata structure if present
        if (parameters.imageHotspotQuestion && parameters.imageHotspotQuestion.backgroundImageSettings) {
          var title = parameters.imageHotspotQuestion.backgroundImageSettings.questionTitle || ((extras && extras.metadata) ? extras.metadata.title : undefined);

          extrasOut.metadata = {
            title: title
          };

          // Remove old parameter
          delete parameters.imageHotspotQuestion.backgroundImageSettings.questionTitle;

          // Move image data out of array -- H5P semantics peculiarity
          parameters.imageHotspotQuestion.backgroundImageSettings = parameters.imageHotspotQuestion.backgroundImageSettings.backgroundImage;
        }

        finished(null, parameters, extrasOut);
      }
    }
  };
})();

    return H5PUpgrades["H5P.ImageHotspotQuestion"]
  },
  "H5P.ImageHotspots-1.10": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.ImageHotspots'] = (function () {
  return {
    1: {
       /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support ImageHotspots 1.1.
       *
       * Moves the fields named x and y into the position group
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      1: function (parameters, finished) {
        // Move x and y
        if (parameters.hotspots !== undefined) {
          for (var i = 0; i < parameters.hotspots.length; i++) {
            parameters.hotspots[i].position = {
              x: parameters.hotspots[i].x || 0,
              y: parameters.hotspots[i].y || 0
            };

            delete parameters.hotspots[i].x;
            delete parameters.hotspots[i].y;
          }
        }

        finished(null, parameters);
      },
      /**
       * Upgrades content parameters to support ImageHotspots 1.3
       *
       * Moves hotspot content into list
       *
       * @param parameters
       * @param finished
       */
      3: function (parameters, finished) {
        if (parameters.hotspots !== undefined) {
          parameters.hotspots.forEach(function (hotspot) {
            if (hotspot.action) {
              hotspot.content = [];
              hotspot.content.push(hotspot.action);
              delete hotspot.action;
            }
          });
        }

        finished(null, parameters);
      },
      /**
       * Upgrades content parameters to support ImageHotspots 1.4
       *
       * Adds '#' in front of hex color provided from color selector widget
       *
       * @param parameters
       * @param finished
       */
      4: function (parameters, finished) {

        // Old content has specified a color, opposed to using the default
        if (parameters.color.charAt(0) !== '#') {
          parameters.color = '#' + parameters.color;
        }

        finished(null, parameters);
      },

      /**
       * Upgrades content parameters to support ImageHotspots 1.8
       *
       * Mark all existing hotspots as being legacy positioned
       *
       * @param parameters
       * @param finished
       */
      8: function (parameters, finished) {
        if (parameters.hotspots !== undefined) {
          parameters.hotspots.forEach(function (hotspot) {
            if (hotspot.position) {
              hotspot.position.legacyPositioning = true;
            }
          });
        }
        finished(null, parameters);
      },

    }
  };
})();

    return H5PUpgrades["H5P.ImageHotspots"]
  },
  "H5P.ImageHotspots-1.11": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.ImageHotspots'] = (function () {
  return {
    1: {
       /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support ImageHotspots 1.1.
       *
       * Moves the fields named x and y into the position group
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      1: function (parameters, finished) {
        // Move x and y
        if (parameters.hotspots !== undefined) {
          for (var i = 0; i < parameters.hotspots.length; i++) {
            parameters.hotspots[i].position = {
              x: parameters.hotspots[i].x || 0,
              y: parameters.hotspots[i].y || 0
            };

            delete parameters.hotspots[i].x;
            delete parameters.hotspots[i].y;
          }
        }

        finished(null, parameters);
      },
      /**
       * Upgrades content parameters to support ImageHotspots 1.3
       *
       * Moves hotspot content into list
       *
       * @param parameters
       * @param finished
       */
      3: function (parameters, finished) {
        if (parameters.hotspots !== undefined) {
          parameters.hotspots.forEach(function (hotspot) {
            if (hotspot.action) {
              hotspot.content = [];
              hotspot.content.push(hotspot.action);
              delete hotspot.action;
            }
          });
        }

        finished(null, parameters);
      },
      /**
       * Upgrades content parameters to support ImageHotspots 1.4
       *
       * Adds '#' in front of hex color provided from color selector widget
       *
       * @param parameters
       * @param finished
       */
      4: function (parameters, finished) {

        // Old content has specified a color, opposed to using the default
        if (parameters.color.charAt(0) !== '#') {
          parameters.color = '#' + parameters.color;
        }

        finished(null, parameters);
      },

      /**
       * Upgrades content parameters to support ImageHotspots 1.8
       *
       * Mark all existing hotspots as being legacy positioned
       *
       * @param parameters
       * @param finished
       */
      8: function (parameters, finished) {
        if (parameters.hotspots !== undefined) {
          parameters.hotspots.forEach(function (hotspot) {
            if (hotspot.position) {
              hotspot.position.legacyPositioning = true;
            }
          });
        }
        finished(null, parameters);
      },
      /**
       *  Asynchronous content upgrade hook.
       * Upgrades content parameters to support ImageHotspots 1.11
       *
       *
       * @param parameters
       * @param finished
       */
      11: function (parameters, finished) {
        if (parameters.iconType) {
          parameters.globalIconType = parameters.iconType;
          delete parameters.iconType;
        }
        if (parameters.icon) {
          parameters.globalIcon = parameters.icon;
          delete parameters.icon;
        }
        if (parameters.iconImage) {
          parameters.globalIconImage = parameters.iconImage;
          delete parameters.iconImage;
        }
        if (parameters.color) {
          parameters.globalColor = parameters.color;
          delete parameters.color;
        }
        finished(null, parameters);
      },

    }
  };
})();

    return H5PUpgrades["H5P.ImageHotspots"]
  },
  "H5P.ImageJuxtaposition-1.5": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.ImageJuxtaposition'] = (function () {
  return {
    1: {
      2: function (parameters, finished, extras) {

        var hasMetadataTitle = (extras && extras.metadata && extras.metadata.title);

        finished(null, parameters, {
          metadata: {
            title: hasMetadataTitle ? extras.metadata.title : parameters.title
          }
        });
      },
      4: function (parameters, finished, extras) {

        // First image
        if (parameters.imageBefore && parameters.imageBefore.imageBefore) {
          // Create new image structure
          parameters.imageBefore.imageBefore = {
            library: 'H5P.Image 1.1',
            // We avoid using H5P.createUUID since this is an upgrade script and H5P function may change
            subContentId: 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (char) {
              var random = Math.random() * 16 | 0, newChar = char === 'x' ? random : (random & 0x3 | 0x8);
              return newChar.toString(16);
            }),
            params: {
              alt: (parameters.imageBefore && parameters.imageBefore.labelBefore) ? parameters.imageBefore.labelBefore : undefined,
              contentName: 'Image',
              file: parameters.imageBefore.imageBefore
            }
          };
        }

        // Second image
        if (parameters.imageAfter && parameters.imageAfter.imageAfter) {
          // Create new image structure
          parameters.imageAfter.imageAfter = {
            library: 'H5P.Image 1.1',
            // We avoid using H5P.createUUID since this is an upgrade script and H5P function may change
            subContentId: 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (char) {
              var random = Math.random() * 16 | 0, newChar = char === 'x' ? random : (random & 0x3 | 0x8);
              return newChar.toString(16);
            }),
            params: {
              alt: (parameters.imageAfter && parameters.imageAfter.labelAfter) ? parameters.imageAfter.labelAfter : undefined,
              contentName: 'Image',
              file: parameters.imageAfter.imageAfter
            }
          };
        }

        finished(null, parameters, extras);
      },

      /*
       * Turn plain title into HTML task description
       */
      5: function (parameters, finished, extras) {
        if (parameters && parameters.title) {
          parameters.taskDescription = '<h2>' + parameters.title + '</h2>';
          delete parameters.title;
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.ImageJuxtaposition"]
  },
  "H5P.ImageMultipleHotspotQuestion-1.0": null,
  "H5P.ImagePair-1.4": null,
  "H5P.ImageSequencing-1.1": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};
H5PUpgrades['H5P.ImageSequencing'] = (function () {
  return {
    1: {
      1: function (parameters, finished) {
        // Wrap summaries to allow tip.

        parameters.behaviour = {
          enableSolution: true,
          enableRetry: true,
          enableResume: true
        };

        parameters.l10n.showSolution = 'Show Solution';
        parameters.l10n.resume = 'Resume';
        parameters.l10n.audioNotSupported = 'Audio Not Supported';
        parameters.l10n.ariaPlay= 'Play the corresponding audio';
        parameters.l10n.ariaMoveDescription= 'Moved @cardDesc from @posSrc to @posDes';
        parameters.l10n.ariaCardDesc = 'sequencing item';


        finished(null, parameters);
      }
    }
  };
}) ();

    return H5PUpgrades["H5P.ImageSequencing"]
  },
  "H5P.ImageSlide-1.1": null,
  "H5P.ImageSlider-1.1": null,
  "H5P.InfoWall-0.4": null,
  "H5P.InteractiveBook-1.15": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.InteractiveBook'] = (function () {
  return {
    1: {
      /**
       * Upgrade cover description to not imply "centered"
       * @param {object} parameters Parameters of content.
       * @param {function} finished Callback.
       * @param {object} extras Metadata.
       */
      6(parameters, finished, extras) {
        if (parameters && parameters.bookCover) {
          const { bookCover } = parameters;

          const convertToImageParams = function (file, alt) {
            const imageParams = {
              library: 'H5P.Image 1.1',
              metadata: {
                contentType: 'Image',
                license: 'U',
                title: 'Untitled Image',
              },
              params: {
                contentName: 'Image',
                decorative: false,
              },
              subContentId: 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
                const random = Math.random() * 16 | 0; const
                  newChar = char === 'x' ? random : (random & 0x3 | 0x8);
                return newChar.toString(16);
              }),
            };

            if (alt) {
              imageParams.params.alt = alt;
            }

            if (file) {
              imageParams.params.file = file;
              if (file.copyright) {
                const { copyright } = file;

                if (copyright.author) {
                  imageParams.metadata.authors = [{
                    name: copyright.author,
                    role: 'Author',
                  }];
                }

                if (copyright.license) {
                  imageParams.metadata.license = copyright.license;
                }

                if (copyright.source) {
                  imageParams.metadata.source = copyright.source;
                }

                if (copyright.title) {
                  imageParams.metadata.title = copyright.title;
                }

                if (copyright.version) {
                  imageParams.metadata.licenseVersion = copyright.version;
                }

                if (copyright.year && !isNaN(parseInt(copyright.year))) {
                  imageParams.metadata.yearFrom = parseInt(copyright.year);
                }

                delete imageParams.params.file.copyright;
              }
            }

            return imageParams;
          };

          if (bookCover.coverAltText || bookCover.coverImage) {
            bookCover.coverMedium = convertToImageParams(bookCover.coverImage, bookCover.coverAltText);
          }

          delete bookCover.coverImage;
          delete bookCover.coverAltText;
        }

        if (parameters && parameters.bookCover && parameters.bookCover.coverDescription) {
          if (parameters.bookCover.coverDescription.substr(0, 2) !== '<p') {
            parameters.bookCover.coverDescription = `<p style="text-align: center;">${parameters.bookCover.coverDescription}</p>`; // was plain text
          }
          else {
            parameters.bookCover.coverDescription = parameters.bookCover.coverDescription.replace(/<p[^>]*>/g, '<p style="text-align: center;">');
          }
        }

        finished(null, parameters, extras);
      },
      11(parameters, finished, extras) {
        if (parameters && parameters.bookCover && parameters.bookCover.coverDescription) {
          const tables = parameters.bookCover.coverDescription.split('<table');
          let newParams = tables[0];

          for (let i = 1; i < tables.length; i++) {
            let tableChanges = false;
            let cellChanges = false;
            let style = 'style="';
            let cellStyle = 'style="';

            // Find and replace border width and style
            if (tables[i].includes('border')) {
              const needle = 'border="';
              const needleStart = tables[i].indexOf(needle);
              const needleEnd = tables[i].indexOf('"', needleStart + needle.length);
              const borderWidth = parseInt(tables[i].substring(needleStart + needle.length, needleEnd));

              style += 'border-style:solid;border-collapse:collapse;' + `border-width:${borderWidth}px;`;
              cellStyle += tables[i].includes('h5p-table')
                ? 'border-style:solid;'
                : 'border-style:double;border-collapse:collapse;border-width:0.15em;';

              tableChanges = true;
              cellChanges = true;
            }
            else {
              style += 'border-style:none;';
              cellStyle += 'border-style:none;';
              tableChanges = true;
              cellChanges = true;
            }

            // Find and replace cell padding
            if (tables[i].includes('cellpadding')) {
              const needle = 'cellpadding="';
              const needleStart = tables[i].indexOf(needle);
              const needleEnd = tables[i].indexOf('"', needleStart + needle.length);
              const cellPadding = parseInt(tables[i].substring(needleStart + needle.length, needleEnd));

              cellStyle += `padding:${cellPadding}px;`;
              tables[i] = tables[i].replace(/cellpadding="[0-9]*"/, '');

              cellChanges = true;
            }

            if (tableChanges) {
              const tagEnd = tables[i].indexOf('>');
              const substring = tables[i].substring(0, tagEnd);

              // Set border style on the table
              if (substring.includes('style="')) {
                tables[i] = substring.replace('style="', style) + tables[i].substring(tagEnd);
              }
              else {
                tables[i] = ` ${style}"${tables[i]}`;
              }
            }

            if (cellChanges) {
              // Set border style on header cells
              const headers = tables[i].split(/<th(?!ead)/);
              tables[i] = headers[0];

              for (let j = 1; j < headers.length; j++) {
                tables[i] += '<th';

                const tagEnd = headers[j].indexOf('>');
                const substring = headers[j].substring(0, tagEnd);

                if (substring.includes('style="')) {
                  tables[i] += substring.replace('style="', cellStyle) + headers[j].substring(tagEnd);
                }
                else {
                  tables[i] += ` ${cellStyle}"${headers[j]}`;
                }
              }

              // Set border style on cells
              const cells = tables[i].split('<td');
              tables[i] = cells[0];

              for (let j = 1; j < cells.length; j++) {
                tables[i] += '<td';

                const tagEnd = cells[j].indexOf('>');
                const substring = cells[j].substring(0, tagEnd);

                if (substring.includes('style="')) {
                  tables[i] += substring.replace('style="', cellStyle) + cells[j].substring(tagEnd);
                }
                else {
                  tables[i] += ` ${cellStyle}"${cells[j]}`;
                }
              }
            }

            newParams += `<table${tables[i]}`;
          }

          parameters.bookCover.coverDescription = newParams;
        }

        finished(null, parameters, extras);
      },
    },
  };
}());

    return H5PUpgrades["H5P.InteractiveBook"]
  },
  "H5P.InteractiveVideo-1.28": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.InteractiveVideo'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.1.
       *
       * Moves interactions into an assets container to be able to add more
       * properties to the video, i.e. a bookmark list
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      1: function (parameters, finished) {

        // Move interactions into assets container
        parameters.interactiveVideo.assets = {
          interactions: parameters.interactiveVideo.interactions,
          bookmarks: []
        };
        delete parameters.interactiveVideo.interactions;

        // Done
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.3.
       *
       * Wraps summary in a container to be able to add IV specific options
       * to the summary task, i.e. when to display the task.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      3: function (parameters, finished) {

        // Move summary task into container
        parameters.interactiveVideo.summary = {
          task: parameters.interactiveVideo.summary,
          displayAt: 3
        };

        // Done
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.5.
       *
       * Adds unique identifiers to sub content?
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      5: function (parameters, finished) {
        if (parameters.interactiveVideo && parameters.interactiveVideo.assets && parameters.interactiveVideo.assets.interactions) {
          var interactions = parameters.interactiveVideo.assets.interactions;
          for (var i = 0; i < interactions.length; i++) {
            if (interactions[i].action && interactions[i].action.subContentId === undefined) {
              // NOTE: We avoid using H5P.createUUID since this is an upgrade script and H5P function may change in the
              // future
              interactions[i].action.subContentId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (char) {
                var random = Math.random()*16|0, newChar = char === 'x' ? random : (random&0x3|0x8);
                return newChar.toString(16);
              });
            }
          }
        }
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.7.
       *
       * Groups all UI text strings to make them eaiser to translate and handle.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      7: function (parameters, finished) {
        var i;
        parameters.l10n = {};

        var keys = ['interaction', 'play', 'pause', 'mute', 'quality', 'unmute', 'fullscreen', 'exitFullscreen', 'summary', 'bookmarks', 'defaultAdaptivitySeekLabel', 'playbackRate', 'rewind10'];
        for (i = 0; i < keys.length; i++) {
          var key = keys[i];
          if (parameters.hasOwnProperty(key)) {
            parameters.l10n[key] = parameters[key];
            delete parameters[key];
          }
        }

        /* Move displayAsButton to displayType  */
        if (parameters.interactiveVideo && parameters.interactiveVideo.assets && parameters.interactiveVideo.assets.interactions) {
          var interactions = parameters.interactiveVideo.assets.interactions;
          for (i = 0; i < interactions.length; i++) {
            var interaction = interactions[i];
            interaction.displayType = (interaction.displayAsButton === undefined || interaction.displayAsButton) ? 'button' : 'poster';
            delete interaction.displayAsButton;

            // Set links displayType to poster
            if (interaction.action && interaction.action.library && interaction.action.library.split(' ')[0] === 'H5P.Link') {
              interaction.displayType = 'poster';
            }
          }
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.7.
       *
       * Groups all UI text strings to make them eaiser to translate and handle.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      10: function (parameters, finished) {
        if (parameters.override) {
          if (parameters.override.overrideButtons) {
            // Set new variables
            parameters.override.showSolutionButton =
                (parameters.override.overrideShowSolutionButton ? 'on' : 'off');
            parameters.override.retryButton =
                (parameters.override.overrideRetry ? 'on' : 'off');
          }

          // Remove old field variables
          delete parameters.override.overrideButtons;
          delete parameters.override.overrideShowSolutionButton;
          delete parameters.override.overrideRetry;
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       *
       * Groups start screen options under a group, hiding nonessential
       * information.
       *
       * Make existing posters have white background. I.e avoid existing posters
       * getting the new default, which is full transparency.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      11: function (parameters, finished) {
        if (parameters.interactiveVideo) {
          var videoParams = parameters.interactiveVideo.video;
          if (videoParams) {
            videoParams.advancedSettings = {};

            videoParams.startScreenOptions = videoParams.startScreenOptions || {};
            videoParams.advancedSettings.startScreenOptions = videoParams.startScreenOptions;
            videoParams.advancedSettings.startScreenOptions.poster = videoParams.poster;
            videoParams.advancedSettings.title = videoParams.title;
            videoParams.advancedSettings.copyright = videoParams.copyright;

            // Remove old fields
            delete videoParams.startScreenOptions;
            delete videoParams.poster;
            delete videoParams.title;
            delete videoParams.copyright;
          }

          if (parameters.interactiveVideo.assets && parameters.interactiveVideo.assets.interactions) {
            var interactions = parameters.interactiveVideo.assets.interactions;
            for (var i = 0; i < interactions.length; i++) {
              var interaction = interactions[i];

              // Set white background + boxShadow for images and textual posters:
              if (interaction && interaction.displayType === 'poster' && interaction.action && interaction.action.library) {
                var lib = interaction.action.library.split(' ')[0];
                if (['H5P.Text', 'H5P.Image', 'H5P.Table'].indexOf(lib) !== -1) {
                  interaction.visuals = {
                    backgroundColor: 'rgba(255,255,255,1)',
                    boxShadow: true
                  };
                }
                else if (lib === 'H5P.Link') {
                  interaction.visuals = {
                    backgroundColor: 'rgba(0, 0, 0, 0.5)',
                    boxShadow: true
                  };
                }
              }
            }
          }
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       *
       * Rename "Advanced settings: Interactive video" to "Start screen options"
       * Remove the group inside it that says "Video start screen options" and
       * puts options directly under the parent.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      12: function (parameters, finished) {

        function moveOldStartScreenOptions(video) {
          // Rename Advanced settings
          video.startScreenOptions = video.advancedSettings;

          // Remove old advanced settings
          delete video.advancedSettings;

          // Move old start screen options to parent
          video.startScreenOptions.poster = video.startScreenOptions.startScreenOptions.poster;
          video.startScreenOptions.hideStartTitle = video.startScreenOptions.startScreenOptions.hideStartTitle;
          video.startScreenOptions.shortStartDescription = video.startScreenOptions.startScreenOptions.shortStartDescription;

          delete video.startScreenOptions.startScreenOptions;

        }

        if (parameters.interactiveVideo && parameters.interactiveVideo.video) {
          moveOldStartScreenOptions (parameters.interactiveVideo.video);
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.17.
       *
       * Sets default value of new parameter buttonOnMobile
       * to true so that old content behaves correctly when transitioning
       * to small screens.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      17: function (parameters, finished) {

        if (parameters.interactiveVideo &&
            parameters.interactiveVideo.assets &&
            parameters.interactiveVideo.assets.interactions) {
          var interactions = parameters.interactiveVideo.assets.interactions;
          for (var i = 0; i < interactions.length; i++) {
            if (interactions[i].buttonOnMobile == undefined) {
              interactions[i].buttonOnMobile = true;
            }
          }
        }

        // Done
        finished(null, parameters);
      },

      20: function (parameters, finished, extras) {
        var title, copyright;

        if (parameters && parameters.interactiveVideo && parameters.interactiveVideo.video && parameters.interactiveVideo.video.startScreenOptions) {
          title = parameters.interactiveVideo.video.startScreenOptions.title;
          copyright = parameters.interactiveVideo.video.startScreenOptions.copyright;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'Interactive Video');
        extras.metadata.licenseExtras = (copyright) ? copyright = copyright.replace(/<[^>]*>?/g, '') : ((extras.metadata.licenseExtras) ? extras.metadata.licenseExtras : undefined);

        finished(null, parameters, extras);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.21.
       *
       * Change data structure to allow new property defaultTrackLabel
       * inside textTracks group
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      21: function (parameters, finished) {
        if (parameters && parameters.interactiveVideo && parameters.interactiveVideo.video && parameters.interactiveVideo.video.textTracks) {
          parameters.interactiveVideo.video.textTracks = {
            videoTrack: parameters.interactiveVideo.video.textTracks
          };
        }
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.25.
       *
       * Change data structure to increase skip prevention granularity
       *
       * @params {Object} parameters
       * @params {function} finished
       */
       25: function (parameters, finished) {
        if (parameters && parameters.override) {
          if (parameters.override.preventSkipping === true) {
            parameters.override.preventSkippingMode = 'both';
          }
          else {
            parameters.override.preventSkippingMode = 'none';
          }
          delete parameters.override.preventSkipping;
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.28.
       *
       * Add "Question" string to localization strings
       * Remove obsolete localization strings
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      28: function (parameters, finished) {
        if (parameters?.l10n && typeof parameters.l10n === 'object' && parameters.l10n !== null) {
          // Keeping "Answered questions" in the respective language is better than overwriting it with "Question"
          parameters.l10n.endcardQuestion = parameters.l10n.endcardTableRowAnsweredQuestions ?? 'Question';
          delete parameters.l10n.endcardTableRowAnsweredQuestions;
        }

        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.InteractiveVideo"]
  },
  "H5P.IVHotspot-1.2": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.IVHotspot'] = (function () {
  return {
    1: {

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IVHotspot 1.2.
       *
       * Makes sure that texts that has been flatten to string
       * is moved to the ariaLabel property of texts.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      2: function (parameters, finished) {

        // Move interactions into assets container
        if (parameters.texts && parameters.texts.length) {
          parameters.texts = {
            ariaLabel: parameters.texts,
            showTitle: false
          }
        }

        // Done
        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.IVHotspot"]
  },
  "H5P.JoubelUI-1.3": null,
  "H5P.KewArCode-1.2": null,
  "H5P.Link-1.3": function (H5P) {
    var H5PUpgrades = {}
/*global H5P*/
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Link'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support link v1.1.
       *
       * Sets protocol to none.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      1: function (parameters, finished) {
        var allowedProtocols = ['http://', 'https://', '/'];
        var urlProtocol;
        var url = parameters.url || '';

        // Check if url had any allowed protocols
        allowedProtocols.forEach(function (protocol) {
          if (url.substr(0, protocol.length) === protocol) {
            urlProtocol = protocol;
            url = url.substr(protocol.length);
          }
        });

        // Set new link widget parameters
        parameters.linkWidget = {
          url: url
        };

        if (urlProtocol) {
          parameters.linkWidget.protocol = urlProtocol;
        } else {
          parameters.linkWidget.protocol = 'other';
        }

        //Remove old url
        delete parameters.url;

        // Done
        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Link"]
  },
  "H5P.MarkTheWords-1.11": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.MarkTheWords'] = (function () {
  return {
    1: {
      1: {
        contentUpgrade: function (parameters, finished) {
          // Moved all behavioural settings into "behaviour" group.
          parameters.behaviour = {
            enableRetry: parameters.enableRetry === undefined ? true: parameters.enableRetry,
            enableSolutionsButton: parameters.enableShowSolution === undefined ? true : parameters.enableShowSolution
          };
          delete parameters.enableRetry;
          delete parameters.enableShowSolution;
          finished(null, parameters);
        }
      },
      5: {
        contentUpgrade: function (parameters, finished) {
          if (parameters.textField !== undefined) {
            parameters.textField = parameters.textField.replace(/\n/g, "<br />");
          }
          finished(null, parameters);
        }
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Mark the Words 1.7
       *
       * Move old feedback message to the new overall feedback system.
       * Do not show the new score points for old content being upgraded.
       *
       * @param {object} parameters
       * @param {function} finished
       */
      7: function (parameters, finished) {
        if (parameters && parameters.score) {
          parameters.overallFeedback = [
            {
              'from': 0,
              'to': 100,
              'feedback': parameters.score
            }
          ];

          delete parameters.score;
        }

        finished(null, parameters);
      },
      9: function (parameters, finished, extras) {
        var title;

        if (parameters) {
          title = parameters.taskDescription;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'Mark the Words');

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.MarkTheWords"]
  },
  "H5P.MaterialDesignIcons-1.0": null,
  "H5P.MathDisplay-1.0": null,
  "H5P.MemoryGame-1.3": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.MemoryGame'] = (function () {
  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Memory Game 1.1.
       *
       * Move card images into card object as this allows for additonal
       * properties for each card.
       *
       * @params {object} parameters
       * @params {function} finished
       */
      1: function (parameters, finished) {
        for (var i = 0; i < parameters.cards.length; i++) {
          parameters.cards[i] = {
            image: parameters.cards[i]
          };
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Memory Game 1.2.
       *
       * Add default behavioural settings for the new options.
       *
       * @params {object} parameters
       * @params {function} finished
       */
      2: function (parameters, finished) {

        parameters.behaviour = {};
        parameters.behaviour.useGrid = false;
        parameters.behaviour.allowRetry = false;

        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.MemoryGame"]
  },
  "H5P.MultiChoice-1.16": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.MultiChoice'] = (function () {
  return {
    1: {
      1: {
        contentUpgrade: function (parameters, finished) {
          // Moved all behavioural settings into "behaviour" group.
          parameters.behaviour = {
            enableRetry: parameters.tryAgain === undefined ? true : parameters.tryAgain,
            enableSolutionsButton: parameters.enableSolutionsButton === undefined ? true : parameters.enableSolutionsButton,
            singleAnswer: parameters.singleAnswer === undefined ? true : parameters.singleAnswer,
            singlePoint: parameters.singlePoint === undefined ? true : parameters.singlePoint,
            randomAnswers: parameters.randomAnswers === undefined ? true : parameters.randomAnswers,
            showSolutionsRequiresInput: parameters.showSolutionsRequiresInput === undefined ? true : parameters.showSolutionsRequiresInput
          };
          if (parameters.UI === undefined) {
            parameters.UI = {};
          }
          parameters.UI.checkAnswerButton = 'Check';
          delete parameters.tryAgain;
          delete parameters.enableSolutionsButton;
          delete parameters.singleAnswer;
          delete parameters.singlePoint;
          delete parameters.randomAnswers;
          delete parameters.showSolutionsRequiresInput;

          finished(null, parameters);
        }
      },
      3: {
        contentUpgrade: function (parameters, finished) {
          parameters.answers.forEach(function (answer) {
            // Add new place for variable and delete old.
            if (answer.tipsAndFeedback === undefined) {
              answer.tipsAndFeedback = {};
            }

            answer.tipsAndFeedback.tip = answer.tip !== undefined ? answer.tip : '';
            answer.tipsAndFeedback.chosenFeedback = answer.chosenFeedback !== undefined ? answer.chosenFeedback : '';
            answer.tipsAndFeedback.notChosenFeedback = answer.notChosenFeedback !== undefined ? answer.notChosenFeedback : '';
            delete answer.tip;
            delete answer.chosenFeedback;
            delete answer.notChosenFeedback;
          });

          finished(null, parameters);
        }
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support MC 1.4.
       *
       * Replaces the single answer checkbox with a select field.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      4: function (parameters, finished) {
        // Determine number of correct choices
        var numCorrect = 0;
        if (parameters.answers) {
          for (var i = 0; i < parameters.answers.length; i++) {
            if (parameters.answers[i].correct) {
              numCorrect++;
            }
          }
        }

        if (!parameters.behaviour) {
          parameters.behaviour = {};
        }
        if (parameters.behaviour.singleAnswer) {
          parameters.behaviour.type = (numCorrect === 1 ? 'auto' : 'single');
        }
        else {
          parameters.behaviour.type = (numCorrect > 1 ? 'auto' : 'multi');
        }
        delete parameters.behaviour.singleAnswer;

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Multiple Choice 1.5.
       *
       * Replaces the task image with a media object.
       * Makes it possible to add a video above the task.
       *
       * @params {object} parameters
       * @params {function} finished
       */
      5: function (parameters, finished) {
        if (parameters.image) {
          parameters.media = {
            library: 'H5P.Image 1.0',
            params: {
              file: parameters.image
            }
          };
          delete parameters.image;
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Multiple Choice 1.10.
       *
       * Move old feedback message to the new overall feedback system.
       * Do not show the new score points for old content being upgraded.
       *
       * @params {object} parameters
       * @params {function} finished
       */
      10: function (parameters, finished) {

        if (parameters && parameters.UI) {
          if (parameters.UI.correctText) {
            if (parameters.UI.almostText) {
              if (parameters.UI.wrongText) {
                // All specified
                parameters.overallFeedback = [
                  {
                    'from': 0,
                    'to': 0,
                    'feedback': parameters.UI.wrongText
                  },
                  {
                    'from': 1,
                    'to': 99,
                    'feedback': parameters.UI.almostText
                  },
                  {
                    'from': 100,
                    'to': 100,
                    'feedback': parameters.UI.correctText
                  }
                ];
              }
              else {
                // Only correct and almost specified
                parameters.overallFeedback = [
                  {
                    'from': 0,
                    'to': 0,
                    'feedback': parameters.UI.feedback || ''
                  },
                  {
                    'from': 1,
                    'to': 99,
                    'feedback': parameters.UI.almostText
                  },
                  {
                    'from': 100,
                    'to': 100,
                    'feedback': parameters.UI.correctText
                  }
                ];
              }
            }
            else {
              if (parameters.UI.wrongText) {
                // Only correct and wrong pecified
                parameters.overallFeedback = [
                  {
                    'from': 0,
                    'to': 0,
                    'feedback': parameters.UI.wrongText
                  },
                  {
                    'from': 1,
                    'to': 99,
                    'feedback': parameters.UI.feedback || ''
                  },
                  {
                    'from': 100,
                    'to': 100,
                    'feedback': parameters.UI.correctText
                  }
                ];
              }
              else {
                // Only correct specified
                parameters.overallFeedback = [
                  {
                    'from': 0,
                    'to': 99,
                    'feedback': parameters.UI.feedback || ''
                  },
                  {
                    'from': 100,
                    'to': 100,
                    'feedback': parameters.UI.correctText
                  }
                ];
              }
            }
          }
          else {
            if (parameters.UI.almostText) {
              if (parameters.UI.wrongText) {
                // Only almost and wrong specified
                parameters.overallFeedback = [
                  {
                    'from': 0,
                    'to': 0,
                    'feedback': parameters.UI.wrongText
                  },
                  {
                    'from': 1,
                    'to': 99,
                    'feedback': parameters.UI.almostText
                  },
                  {
                    'from': 100,
                    'to': 100,
                    'feedback': parameters.UI.feedback || ''
                  }
                ];
              }
              else {
                // Only almost specified
                parameters.overallFeedback = [
                  {
                    'from': 0,
                    'to': 0,
                    'feedback': parameters.UI.feedback || ''
                  },
                  {
                    'from': 1,
                    'to': 99,
                    'feedback': parameters.UI.almostText
                  },
                  {
                    'from': 100,
                    'to': 100,
                    'feedback': parameters.UI.feedback || ''
                  }
                ];
              }
            }
            else {
              if (parameters.UI.wrongText) {
                // Only wrong specified
                parameters.overallFeedback = [
                  {
                    'from': 0,
                    'to': 0,
                    'feedback': parameters.UI.wrongText
                  },
                  {
                    'from': 1,
                    'to': 100,
                    'feedback': parameters.UI.feedback || ''
                  }
                ];
              }
              else {
                // None specified
                if (parameters.UI.feedback) {
                  parameters.overallFeedback = [
                    {
                      'from': 0,
                      'to': 100,
                      'feedback': parameters.UI.feedback
                    }
                  ];
                }
              }
            }
          }

          // Remove old feedback messages
          delete parameters.UI.correctText;
          delete parameters.UI.almostText;
          delete parameters.UI.wrongText;
          delete parameters.UI.feedback;
        }

        finished(null, parameters);
      },

      13: function (parameters, finished, extras) {
        var title;

        if (parameters && parameters.question) {
          title = parameters.question;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'Multiple Choice');

        finished(null, parameters, extras);
      },
      /**
       * Move disableImageZooming from behaviour to media
       *
       * @param {object} parameters
       * @param {function} finished
       */
      14: function (parameters, finished) {
        // If image has been used, move it down in the hierarchy and add disableImageZooming
        if (parameters && parameters.media) {
          parameters.media = {
            type: parameters.media,
            disableImageZooming: (parameters.behaviour && parameters.behaviour.disableImageZooming) ? parameters.behaviour.disableImageZooming : false
          };
        }

        // Delete old disableImageZooming
        if (parameters && parameters.behaviour) {
          delete parameters.behaviour.disableImageZooming;
        }
        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.MultiChoice"]
  },
  "H5P.MultiMediaChoice-0.3": null,
  "H5P.Nil-1.0": null,
  "H5P.OpenEndedQuestion-1.0": null,
  "H5P.PersonalityQuiz-1.0": null,
  "H5P.Question-1.4": null,
  "H5P.Question-1.5": null,
  "H5P.Questionnaire-1.3": null,
  "H5P.QuestionSet-1.21": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.QuestionSet'] = (function () {
  return {
    1: {
      3: function (parameters, finished) {
        for (var i = 0; i < parameters.questions.length; i++) {
          if (parameters.questions[i].subContentId === undefined) {
            // NOTE: We avoid using H5P.createUUID since this is an upgrade script and H5P function may change in the
            // future
            parameters.questions[i].subContentId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(char) {
              var random = Math.random()*16|0, newChar = char === 'x' ? random : (random&0x3|0x8);
              return newChar.toString(16);
            });
          }
        }
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support IV 1.7.
       *
       * Groups all UI text strings to make them eaiser to translate and handle.
       *
       * @params {Object} parameters
       * @params {function} finished
       */
      8: function (parameters, finished) {

        if (parameters.override) {
          if (parameters.override.overrideButtons) {
            // Set new variables
            parameters.override.showSolutionButton =
                (parameters.override.overrideShowSolutionButton ? 'on' : 'off');
            parameters.override.retryButton =
                (parameters.override.overrideRetry ? 'on' : 'off');
          }

          // Remove old field variables
          delete parameters.override.overrideButtons;
          delete parameters.override.overrideShowSolutionButton;
          delete parameters.override.overrideRetry;
        }

        // Move copyright dialog question label
        if (parameters.questionLabel) {
          parameters.texts = parameters.texts || {};
          parameters.texts.questionLabel = parameters.questionLabel;
        }

        // Remove old copyright dialog question label
        delete parameters.questionLabel;

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       *
       * Upgrade params to support overall feedback
       *
       * @param  {Object} parameters
       * @param  {function} finished
       */
      13: function (parameters, finished) {

        parameters.endGame = parameters.endGame || {};
        parameters.endGame.overallFeedback = [];

        if (parameters.endGame.scoreString) {
          parameters.endGame.overallFeedback.push({
            from: 0,
            to: 100,
            feedback: parameters.endGame.scoreString
          });

          delete parameters.endGame.scoreString;
        }

        // Group old feedback fields
        if (parameters.endGame.successGreeting ||
            parameters.endGame.successComment ||
            parameters.endGame.failGreeting ||
            parameters.endGame.failComment) {
          parameters.endGame.oldFeedback = {};
          if (parameters.endGame.successGreeting) {
            parameters.endGame.oldFeedback.successGreeting = parameters.endGame.successGreeting;
          }
          if (parameters.endGame.successComment) {
            parameters.endGame.oldFeedback.successComment = parameters.endGame.successComment;
          }
          if (parameters.endGame.failGreeting) {
            parameters.endGame.oldFeedback.failGreeting = parameters.endGame.failGreeting;
          }
          if (parameters.endGame.failComment) {
            parameters.endGame.oldFeedback.failComment = parameters.endGame.failComment;
          }
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * 
       * Upgrades params to handle new location of background image
       * 
       * @param {Object} parameters 
       * @param {function} finished 
       */
      21: function (parameters, finished) {
        if (parameters.backgroundImage) {
          parameters.override = parameters.override ?? {};
          parameters.override.backgroundImage = {
            ...parameters.backgroundImage
          };
          delete parameters.backgroundImage;
        }
        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.QuestionSet"]
  },
  "H5P.Row-1.3": null,
  "H5P.RowColumn-1.3": null,
  "H5P.Shape-1.0": null,
  "H5P.SimpleMultiChoice-1.1": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.SimpleMultiChoice'] = (function ($) {
  return {
    1: {
      1: function (params, finished) {
        if (params && params.alternatives) {
          for (var i = 0 ; i < params.alternatives.length; i++) {
            params.alternatives[i] = {
              text: params.alternatives[i],
              feedback: {
                chosenFeedback: '',
                notChosenFeedback: ''
              }
            }
          }
        }
        // Send it back
        finished(null, params);
      }
    }
  };
})(H5P.jQuery);

    return H5PUpgrades["H5P.SimpleMultiChoice"]
  },
  "H5P.SingleChoiceSet-1.11": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.SingleChoiceSet'] = (function () {
  return {
    1: {
      7: function (options, finished) {
        if (options.choices != undefined) {
          for (var i = 0; i < options.choices.length; i++) {
            if (options.choices[i] && options.choices[i].subContentId === undefined) {
              // NOTE: We avoid using H5P.createUUID since this is an upgrade script and H5P function may change in the
              // future
              options.choices[i].subContentId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(char) {
                var random = Math.random()*16|0, newChar = char === 'x' ? random : (random&0x3|0x8);
                return newChar.toString(16);
              });
            }
          }
        }

        finished(null, options);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Single Choice Set 1.9
       *
       * Move old feedback message to the new overall feedback system.
       *
       * @param {object} parameters
       * @param {function} finished
       */
      9: function (parameters, finished) {
        if (parameters && parameters.l10n && parameters.l10n.resultSlideTitle) {
          parameters.overallFeedback = [
            {
              'from': 0,
              'to': 100,
              'feedback': parameters.l10n.resultSlideTitle
            }
          ];

          delete parameters.l10n.resultSlideTitle;
        }

        finished(null, parameters);
      },
      11: function (parameters, finished, extras) {
        var title;

        if (parameters && parameters.choices && parameters.choices[0] && parameters.choices[0].question) {
          title = parameters.choices[0].question;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'Single Choice Set');

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.SingleChoiceSet"]
  },
  "H5P.SortParagraphs-0.11": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.SortParagraphs'] = (function () {
  return {
    0: {
      /**
       * Asynchronous content upgrade hook.
       *
       * Remove obsolete parameter
       *
       * @param {object} parameters Parameters.
       * @param {function} finished Callback.
       * @param {object} extras Extra parameters.
       */
      10: function (parameters, finished, extras) {
        if (parameters && parameters.behaviour) {
          delete parameters.behaviour.arrowsPositions;
        }

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.SortParagraphs"]
  },
  "H5P.SoundJS-1.0": null,
  "H5P.SpeakTheWords-1.5": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.SpeakTheWords'] = (function () {
  return {
    1: {
      /**
       * Makes incorrect and correct answer texts more visible
       *
       * @param parameters
       * @param finished
       */
      2: function (parameters, finished) {
        if (parameters.l10n) {
          if (parameters.l10n.incorrectAnswerText) {
            parameters.incorrectAnswerText = parameters.l10n.incorrectAnswerText;
            delete parameters.l10n.incorrectAnswerText;
          }

          if (parameters.l10n.correctAnswerText) {
            parameters.correctAnswerText = parameters.l10n.correctAnswerText;
            delete parameters.l10n.correctAnswerText;
          }
        }
        finished(null, parameters);
      }
    }
  }
})();

    return H5PUpgrades["H5P.SpeakTheWords"]
  },
  "H5P.SpeakTheWordsSet-1.3": null,
  "H5P.StandardPage-1.5": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.StandardPage'] = (function () {
  return {
    1: {
      4: function (parameters, finished, extras) {
        var title;

        if (parameters) {
          title = parameters.title;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'Standard Page');

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.StandardPage"]
  },
  "H5P.StructureStrip-1.0": null,
  "H5P.Summary-1.10": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Summary'] = (function () {
  return {
    1: {
      1: {
        contentUpgrade: function (parameters, finished) {
          // Wrap summaries to allow tip.
          if (parameters.summaries !== undefined) {
            for (var i = 0; i < parameters.summaries.length; i++) {
              parameters.summaries[i] = {
                summary: parameters.summaries[i]
              };
            }
          }

          finished(null, parameters);
        }
      },
      6: function (parameters, finished) {
        if (parameters.summaries !== undefined) {
          for (var i = 0; i < parameters.summaries.length; i++) {
            if (parameters.summaries[i].subContentId === undefined) {
              // NOTE: We avoid using H5P.createUUID since this is an upgrade script and H5P function may change in the
              // future
              parameters.summaries[i].subContentId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (char) {
                var random = Math.random() * 16 | 0, newChar = char === 'x' ? random : (random & 0x3 | 0x8);
                return newChar.toString(16);
              });
            }
          }
        }

        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Summary 1.8
       *
       * Move old feedback message to the new overall feedback system.
       *
       * @params {object} parameters
       * @params {function} finished
       */
      8: function (parameters, finished) {
        if (parameters && parameters.summary) {
          parameters.overallFeedback = [
            {
              'from': 0,
              'to': 100,
              'feedback': parameters.summary
            }
          ];

          delete parameters.summary;
        }

        finished(null, parameters);
      },
      10: function (parameters, finished, extras) {
        var title;

        if (parameters && parameters.intro) {
          title = parameters.intro;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'Summary');

        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Summary"]
  },
  "H5P.Table-1.2": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Table'] = (function () {
  return {
    1: {
      2: function (parameters, finished, extras) {
        const tables = parameters.text.split('<table');
        let newParams = tables[0];

        for (let i = 1; i < tables.length; i++) {
          let tableChanges = false;
          let cellChanges = false;
          let style = 'style="';
          let cellStyle = 'style="';

          // Find and replace border width and style
          if (tables[i].includes('border')) {
            const needle = 'border="';
            const needleStart = tables[i].indexOf(needle);
            const needleEnd = tables[i].indexOf('"', needleStart + needle.length);
            const borderWidth = parseInt(tables[i].substring(needleStart + needle.length, needleEnd));

            style += 'border-style:solid;border-collapse:collapse;' + 'border-width:' + borderWidth + 'px;';
            cellStyle += tables[i].includes('h5p-table') ?
              'border-style:solid;' :
              'border-style:double;border-collapse:collapse;border-width:0.15em;';

            tableChanges = true;
            cellChanges = true;
          }

          // Find and replace cell padding
          if (tables[i].includes('cellpadding')) {
            const needle = 'cellpadding="';
            const needleStart = tables[i].indexOf(needle);
            const needleEnd = tables[i].indexOf('"', needleStart + needle.length);
            const cellPadding = parseInt(tables[i].substring(needleStart + needle.length, needleEnd));

            cellStyle += 'padding:' + cellPadding + 'px;';
            tables[i] = tables[i].replace(/cellpadding="[0-9]*"/, '');

            cellChanges = true;
          }

          if (tableChanges) {
            const tagEnd = tables[i].indexOf('>');
            let substring = tables[i].substring(0, tagEnd);

            // Set border style on the table
            if (substring.includes('style="')) {
              tables[i] = substring.replace('style="', style) + tables[i].substring(tagEnd);
            }
            else {
              tables[i] = ' ' + style + '"' + tables[i];
            }
          }

          if (cellChanges) {
            // Set border style on header cells
            let headers = tables[i].split(/<th(?!ead)/);
            tables[i] = headers[0];

            for (let j = 1; j < headers.length; j++) {
              tables[i] += '<th';

              const tagEnd = headers[j].indexOf('>');
              let substring = headers[j].substring(0, tagEnd);

              if (substring.includes('style="')) {
                tables[i] += substring.replace('style="', cellStyle) + headers[j].substring(tagEnd);
              }
              else {
                tables[i] += ' ' + cellStyle + '"' + headers[j];
              }
            }

            // Set border style on cells
            let cells = tables[i].split('<td');
            tables[i] = cells[0];

            for (let j = 1; j < cells.length; j++) {
              tables[i] += '<td';

              const tagEnd = cells[j].indexOf('>');
              let substring = cells[j].substring(0, tagEnd);

              if (substring.includes('style="')) {
                tables[i] += substring.replace('style="', cellStyle) + cells[j].substring(tagEnd);
              }
              else {
                tables[i] += ' ' + cellStyle + '"' + cells[j];
              }
            }
          }

          newParams += '<table' + tables[i];
        }

        parameters.text = newParams;
        finished(null, parameters, extras);
      }
    }
  };
})();
    return H5PUpgrades["H5P.Table"]
  },
  "H5P.Text-1.1": null,
  "H5P.TextInputField-1.2": null,
  "H5P.TextUtilities-1.3": null,
  "H5P.ThreeImage-0.5": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.ThreeImage'] = (function () {
  return {
    0: {
      2: function (parameters, finished) {
        if (parameters && parameters.context &&
            parameters.context.behaviour && parameters.context.behaviour.length) {
          // Add wrapper for audio
          const audio = parameters.context.behaviour;
          parameters.context.behaviour = {
            audio: audio
          };
        }
        finished(null, parameters);
      },
      4: function (parameters, finished) {
        if (parameters && parameters.behaviour) {
          parameters.behaviour.label = {
            showLabel: false,
            labelPosition: 'right'
          };
        }
        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.ThreeImage"]
  },
  "H5P.ThreeJS-1.0": null,
  "H5P.ThreeSixty-0.3": null,
  "H5P.Timeline-1.1": null,
  "H5P.Timer-0.4": null,
  "H5P.Transition-1.0": null,
  "H5P.TrueFalse-1.8": function (H5P) {
    var H5PUpgrades = {}
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.TrueFalse'] = (function () {
  return {
    1: {
      5: function (parameters, finished, extras) {
        var title;

        if (parameters && parameters.question) {
          title = parameters.question;
        }

        extras = extras || {};
        extras.metadata = extras.metadata || {};
        extras.metadata.title = (title) ? title.replace(/<[^>]*>?/g, '') : ((extras.metadata.title) ? extras.metadata.title : 'True-False');

        finished(null, parameters, extras);
      },
      /**
       * Move disableImageZooming from behaviour to media
       *
       * @param {object} parameters
       * @param {function} finished
       */
      6: function (parameters, finished) {
        // If image has been used, move it down in the hierarchy and add disableImageZooming
        if (parameters && parameters.media) {
          parameters.media = {
            type: parameters.media,
            disableImageZooming: (parameters.behaviour && parameters.behaviour.disableImageZooming) ? parameters.behaviour.disableImageZooming : false
          };
        }

        // Delete old disableImageZooming
        if (parameters && parameters.behaviour) {
          delete parameters.behaviour.disableImageZooming;
        }
        finished(null, parameters);
      }
    }
  };
})();

    return H5PUpgrades["H5P.TrueFalse"]
  },
  "H5P.TwitterUserFeed-1.0": null,
  "H5P.Video-1.6": function (H5P) {
    var H5PUpgrades = {}
/** @namespace H5PUpgrades */
var H5PUpgrades = H5PUpgrades || {};

H5PUpgrades['H5P.Video'] = (function () {

  /**
   * Help move and rename object properties.
   *
   * @private
   * @param {Object} oldObj The object that has the property
   * @param {String} oldProp The old property name
   * @param {String} newProp The new property name OR the new object.
   * @param {Object} [newObj] The new object for the property.
   */
  var moveProp = function (oldObj, oldProp, newProp, newObj) {
    if (!oldObj.hasOwnProperty(oldProp)) {
      return;
    }

    if (!(newProp instanceof String) && typeof newProp !== 'string') {
      // Allow using dropping newProp and using it as the new Object
      newObj = newProp;
      newProp = oldProp;
    }
    else if (!newObj) {
      // Move on same object
      newObj = oldObj;
    }

    newObj[newProp] = oldObj[oldProp];
    delete oldObj[oldProp];
  };

  return {
    1: {
      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Video 1.1.
       *
       * Renames some parameters to better suiting names, groups language
       * localizations and moves copyrights to new object.
       *
       * @public
       * @params {Object} parameters
       * @params {Function} finished
       */
      1: function (parameters, finished) {

        // Use new names that better fits
        moveProp(parameters, 'files', 'sources');
        moveProp(parameters, 'fitToWrapper', 'fit');

        if (parameters.contentName) {
          // Create new group for language localization
          parameters.l10n = {};
          moveProp(parameters, 'contentName', 'name', parameters.l10n);
        }

        // Move old copyright properties
        var source;
        if (parameters.copyright && parameters.sources && parameters.sources[0]) {
          source = parameters.sources[0];
        }
        if (source && source.copyright) {
          var props = ['title', 'author', 'source', 'license'];
          for (var i = 0; i < props.length; i++) {
            var prop = props[i];
            if (parameters.copyright[prop] && !source.copyright[prop]) {
              moveProp(parameters.copyright, prop, source.copyright);
            }
          }
        }
        if (parameters.copyright) {
          delete parameters.copyright;
        }

        // Done
        finished(null, parameters);
      },

      /**
       * Asynchronous content upgrade hook.
       * Upgrades content parameters to support Video 1.2.
       *
       * Groups visuals, playback and a11y.
       *
       * @public
       * @params {Object} parameters
       * @params {Function} finished
       */
      2: function (parameters, finished) {

        // Regroup to visuals
        parameters.visuals = {};
        parameters.visuals.poster = parameters.poster;
        parameters.visuals.fit = parameters.fit;
        parameters.visuals.controls = parameters.controls;

        delete parameters.poster;
        delete parameters.fit;
        delete parameters.controls;

        // Regroup to playback
        parameters.playback = {};
        parameters.playback.autoplay = parameters.autoplay;
        parameters.playback.loop = parameters.loop;

        delete parameters.autoplay;
        delete parameters.loop;

        // Placeholder for a11y
        parameters.a11y = [];

        // Done
        finished(null, parameters);
      },

      5: function (parameters, finished, extras) {
        if (parameters.sources && parameters.sources.length > 0) {
          var copyright = parameters.sources[0].copyright;
          if (copyright) {
            var years = [];
            if (copyright.year) {
              // Try to find start and end year
              years = copyright.year
                .replace(' ', '')
                .replace('--', '-') // Try to check for LaTeX notation
                .split('-');
            }
            var yearFrom = (years.length > 0) ? new Date(years[0]).getFullYear() : undefined;
            var yearTo = (years.length > 0) ? new Date(years[1]).getFullYear() : undefined;

            // Build metadata object
            var metadata = {
              title: copyright.title,
              authors: (copyright.author) ? [{name: copyright.author, role: 'Author'}] : undefined,
              source: copyright.source,
              yearFrom: isNaN(yearFrom) ? undefined : yearFrom,
              yearTo: isNaN(yearTo) ? undefined : yearTo,
              license: copyright.license,
              licenseVersion: copyright.version
            };

            extras = extras || {};
            extras.metadata = metadata;

            parameters.sources.forEach(function(source) {
              delete source.copyright;
            });
          }
        }

        // Done
        finished(null, parameters, extras);
      }
    }
  };
})();

    return H5PUpgrades["H5P.Video"]
  },
  "H5PEditor.ARMarkerGenerator-1.0": null,
  "H5PEditor.AudioRecorder-1.0": null,
  "H5PEditor.BranchingQuestion-1.0": null,
  "H5PEditor.BranchingScenario-1.5": null,
  "H5PEditor.Collage-0.3": null,
  "H5PEditor.ColorSelector-1.0": null,
  "H5PEditor.ColorSelector-1.3": null,
  "H5PEditor.CoursePresentation-1.26": null,
  "H5PEditor.DateTime-1.0": null,
  "H5PEditor.DragQuestion-1.10": null,
  "H5PEditor.Duration-1.1": null,
  "H5PEditor.GameMap-1.2": null,
  "H5PEditor.ImageCoordinateSelector-1.2": null,
  "H5PEditor.ImageHotspotQuestion-1.8": null,
  "H5PEditor.ImageMultipleHotspotQuestion-1.0": null,
  "H5PEditor.ImportantDescription-0.1": null,
  "H5PEditor.InfoWall-0.2": null,
  "H5PEditor.InfoWallPassiveList-0.1": null,
  "H5PEditor.InputRow-1.0": null,
  "H5PEditor.InteractiveVideo-1.26": null,
  "H5PEditor.KewArCode-1.0": null,
  "H5PEditor.QuestionSetTextualEditor-1.3": null,
  "H5PEditor.RadioGroup-1.1": null,
  "H5PEditor.RadioSelector-1.2": null,
  "H5PEditor.RangeList-1.0": null,
  "H5PEditor.SelectToggleFields-1.1": null,
  "H5PEditor.Shape-1.0": null,
  "H5PEditor.ShowWhen-1.0": null,
  "H5PEditor.SingleChoiceSetTextualEditor-1.0": null,
  "H5PEditor.SummaryTextualEditor-1.1": null,
  "H5PEditor.TableList-1.0": null,
  "H5PEditor.ThreeDModelLoader-1.0": null,
  "H5PEditor.ThreeImage-0.5": null,
  "H5PEditor.Timecode-1.2": null,
  "H5PEditor.UrlField-1.2": null,
  "H5PEditor.VerticalTabs-1.3": null,
  "H5PEditor.Wizard-1.2": null,
  "jQuery.ui-1.10": null,
  "Shepherd-1.0": null,
  "TimelineJS-1.1": null
}
