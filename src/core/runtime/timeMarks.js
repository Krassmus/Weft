// The time marks of a video or a sound while it plays (VideoStopPoint in core/types.ts). Inlined ahead of player.runtime.js (buildRuntimeHtml.ts), and
// tested without a browser (tests/timeMarks.test.ts): all it needs of the page is handed in.

/**
 * Makes each time mark's own event happen the moment playback reaches it - a block elsewhere can use it as an Aufbau/Abbau trigger - and pauses at one that
 * stops the video; the video going on from there is an event as well.
 *
 * "Reached" is "crossed since the last tick", not "currentTime is the time": timeupdate does not come with every frame. The video pauses where it happens to
 * be when that is noticed (it is not set back), and a second stop point reached in the same tick waits until it goes on - playing, every one is stopped at.
 *
 * Jumping is not watching. Marks jumped over do not stop the video and leave nothing behind: of what they would have shown and taken away again, nothing
 * happens. Moving away from the stop point the video stands at takes away what was shown there. A required task that is still open cannot be jumped over.
 *
 * `video`: the element. `stopPoints`: in the order of their times. `host`: stopEvent(markId), resumeEvent(markId) - the ids of the events;
 * happened(eventId); triggersFrom(eventId) - the page's triggers that go out from it; send(trigger) - lets one of them go; isPendingTask(blockId).
 */
export function watchTimeMarks(video, stopPoints, host) {
  var lastCheck = -1; // not 0: a mark at the very start happens with the first tick
  var standingAt = null; // the stop point that has paused the video, until it goes on
  var markTime = 0; // its time, and where the video really came to stand
  var standPosition = 0;
  var jumped = false;

  function leave() {
    if (standingAt === null) return;
    var left = standingAt;
    standingAt = null;
    host.happened(host.resumeEvent(left));
  }

  // Whether the event makes a required task appear that has not been done yet.
  function showsPendingTask(eventId) {
    return host.triggersFrom(eventId).some(function (trigger) {
      var effect = /^block-entrance:(.*)$/.exec(trigger.to);
      return !!effect && host.isPendingTask(effect[1]);
    });
  }

  // The events of the marks jumped over (`passed`, in playback order; `resumed` is the going on after a stop point): of what they do to a block only the
  // last thing counts, so nothing piles up and nothing flashes by. A stop point that was never stood at has not gone on: of what follows that, only what
  // takes something away counts. `reached`: the events that happen right after anyway - what they do to a block is not done twice.
  function jumpOver(passed, reached) {
    var last = {}; // block id -> the trigger that says whether it is there
    var others = [];
    passed.forEach(function (event) {
      host.triggersFrom(event.id).forEach(function (trigger) {
        var effect = /^block-(entrance|exit):(.*)$/.exec(trigger.to);
        if (effect) {
          if (!event.resumed || effect[1] === "exit") last[effect[2]] = trigger;
        } else if (!event.resumed) others.push(trigger);
      });
    });
    reached.forEach(function (eventId) {
      host.triggersFrom(eventId).forEach(function (trigger) {
        var effect = /^block-(?:entrance|exit):(.*)$/.exec(trigger.to);
        if (effect) delete last[effect[1]];
      });
    });
    Object.keys(last).forEach(function (blockId) {
      others.push(last[blockId]);
    });
    others.forEach(host.send);
  }

  video.addEventListener("seeking", function () {
    jumped = true;
  });
  video.addEventListener("play", leave);
  video.addEventListener("timeupdate", function () {
    var current = video.currentTime;
    var jump = jumped || video.seeking;
    // Standing at a stop point nothing is watched.
    if (!jump && standingAt !== null && video.paused) return;
    jumped = false;
    if (jump && standingAt !== null && (current > standPosition + 0.25 || current < markTime - 0.05)) leave();
    var passed = [];
    var reached = [];
    var pauseAt = null;
    for (var i = 0; i < stopPoints.length; i++) {
      var mark = stopPoints[i];
      if (!(lastCheck < mark.timeSeconds && current >= mark.timeSeconds)) continue;
      if (!jump && pauseAt !== null && mark.timeSeconds > pauseAt.timeSeconds) break;
      var eventId = host.stopEvent(mark.id);
      var over = jump && current - mark.timeSeconds > 0.5;
      if (over && !(mark.stopsVideo && showsPendingTask(eventId))) {
        passed.push({ id: eventId });
        if (mark.stopsVideo) passed.push({ id: host.resumeEvent(mark.id), resumed: true });
        continue;
      }
      // (Back to the required task: there the video stands.)
      if (over) video.currentTime = current = mark.timeSeconds;
      reached.push(eventId);
      if (mark.stopsVideo) pauseAt = mark;
    }
    if (passed.length > 0) jumpOver(passed, reached);
    reached.forEach(host.happened);
    if (pauseAt !== null) {
      if (standingAt !== pauseAt.id) leave();
      standingAt = pauseAt.id;
      markTime = pauseAt.timeSeconds;
      video.pause();
      standPosition = video.currentTime;
    }
    // (What lies between the stop point and where the video has run on to is still to come.)
    lastCheck = pauseAt !== null && !jump ? pauseAt.timeSeconds : current;
  });
}
