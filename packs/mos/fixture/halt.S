; End the simulator run with main's result still in A/X.
.global __after_main
.section .after_main,"ax",@progbits
__after_main:
  sei
  stp
