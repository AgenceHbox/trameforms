/**
 * Adjusts the height of the Trameforms frames to their content.
 *
 * The /embed/<slug> page only sends { type: "trameforms:resize", height: <px> }. A message is
 * accepted when it comes from the window of one of our frames AND from the origin of its address.
 */
( function () {
	'use strict';

	var MESSAGE_TYPE = 'trameforms:resize';
	var MAX_HEIGHT = 20000;

	function originOf( address ) {
		try {
			return new URL( address ).origin;
		} catch ( error ) {
			return null;
		}
	}

	window.addEventListener( 'message', function ( event ) {
		var data = event.data;
		if ( ! event.source || ! data || data.type !== MESSAGE_TYPE ) {
			return;
		}
		var height = Number( data.height );
		if ( ! ( height > 0 ) || height > MAX_HEIGHT ) {
			return;
		}
		var frames = document.querySelectorAll( 'iframe.trameforms-iframe' );
		for ( var i = 0; i < frames.length; i++ ) {
			if ( frames[ i ].contentWindow === event.source ) {
				if ( originOf( frames[ i ].src ) === event.origin ) {
					frames[ i ].style.height = Math.ceil( height ) + 'px';
				}
				return;
			}
		}
	} );
} )();
