/** pace (วินาที/กม.) จากระยะ (เมตร) และเวลา (วินาที); ข้อมูลไม่พอ = null */
function paceSecondsPerKm(distanceM, durationS) {
  if (!(distanceM > 0) || !(durationS > 0)) return null;
  return Math.round((durationS * 1000) / distanceM);
}

module.exports = { paceSecondsPerKm };
