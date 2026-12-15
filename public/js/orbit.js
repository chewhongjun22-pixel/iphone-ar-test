// A drag steers the observer around the city. Distances are in CSS pixels,
// so the same fraction of the viewport gives the same arc on every screen.
// Aircraft controls, pinches and tracked AR orientation are independent.
export const orbitYaw=(dx,width)=>2.92*dx/Math.max(1,width);
export const orbitRise=(dy,height)=>1.65*dy/Math.max(1,height);

// Looking across the basin from the Civic District towards the Sands.
export const marinaHeading=-2.064;
